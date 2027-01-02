# frozen_string_literal: true

require 'net/http'
require 'json'
require 'base64'
require 'openssl'
require 'securerandom'

# Vizzly visual regression testing client
module Vizzly
  class Error < StandardError; end

  # Default port for local TDD server
  DEFAULT_TDD_PORT = 47392
  class Client # rubocop:disable Metrics/ClassLength
    attr_reader :server_url, :disabled

    def initialize(server_url: nil, fail_on_diff: nil)
      @server_info = nil
      @unverified_server = false
      @configured_fail_on_diff = fail_on_diff
      @server_url = server_url || discover_server_url
      @capture_token ||= capture_token if @server_url
      if inherited_local_server? && !@capture_token
        @unverified_server = true
        @server_url = nil
      end
      @disabled = ENV['VIZZLY_ENABLED'] == 'false'
      @warned = false
    end

    # Take a screenshot for visual regression testing
    #
    # @param name [String] Unique name for the screenshot
    # @param image_data [String] PNG image data as binary string
    # @param options [Hash] Optional configuration
    # @option options [Hash] :properties Additional properties to attach
    # @option options [Numeric] :threshold Delta E comparison threshold. When
    #   omitted, the server's configured threshold is used.
    # @option options [Integer] :min_cluster_size Ignore connected diff
    #   clusters smaller than this size. When omitted, the server config is used.
    # @option options [Boolean] :full_page Whether this is a full page screenshot
    # @option options [String] :build_id Build ID for grouping screenshots
    # @option options [Numeric] :request_timeout Request timeout in milliseconds
    #
    # @return [Hash, nil] Response data or nil if disabled/failed
    #
    # @example
    #   client = Vizzly::Client.new
    #   image_data = File.binread('screenshot.png')
    #   client.screenshot('homepage', image_data)
    #
    # @example With options
    #   client.screenshot('checkout', image_data,
    #     properties: { theme: 'dark', locale: 'en-US' },
    #     threshold: 5
    #   )
    def screenshot(name, image_data, options = {}) # rubocop:disable Metrics
      return nil if disabled?

      unless @server_url
        if @unverified_server
          warn_once('Vizzly could not verify the local TDD server. Screenshots will be skipped. ' \
                    'Upgrade the CLI and restart the TDD server, then rerun your tests.')
        else
          warn_once('Vizzly client not initialized. Screenshots will be skipped.')
        end
        disable!
        return nil
      end

      image_base64 = Base64.strict_encode64(image_data)
      options = normalize_options(options)
      normalized = normalize_screenshot_options(options)

      request_timeout = normalized[:request_timeout]
      request_timeout_seconds = request_timeout ? request_timeout.to_f / 1000.0 : 30
      build_id = normalized[:build_id] || ENV.fetch('VIZZLY_BUILD_ID', nil)

      payload = {
        name: name,
        image: image_base64,
        type: 'base64',
        buildId: build_id,
        properties: normalized[:properties],
        threshold: normalized[:threshold],
        minClusterSize: normalized[:minClusterSize],
        fullPage: normalized[:fullPage]
      }.compact

      uri = URI("#{@server_url}/screenshot")
      uri.host = '127.0.0.1' if @capture_token

      begin
        response = Net::HTTP.start(
          uri.host,
          uri.port,
          use_ssl: uri.scheme == 'https',
          open_timeout: 10,
          read_timeout: request_timeout_seconds
        ) do |http|
          request = Net::HTTP::Post.new(uri)
          if @capture_token
            verify_capture_server(http)
            request['X-Vizzly-Capture'] = @capture_token
          end
          request['Content-Type'] = 'application/json'
          request.body = JSON.generate(payload)
          http.request(request)
        end

        unless response.is_a?(Net::HTTPSuccess)
          error_data = begin
            JSON.parse(response.body)
          rescue JSON::ParserError, StandardError
            {}
          end

          # In TDD mode with visual differences, log but don't raise
          if response.code == '422' && error_data['tddMode'] && error_data['comparison']
            comp = error_data['comparison']
            diff_percent = comp['diffPercentage']&.round(2) || 0.0

            if fail_on_diff?
              raise Error,
                    "Visual diff detected for \"#{comp['name'] || name}\" (#{comp['diffPercentage'] || 0}% difference)"
            end

            # Extract port from server_url
            port = begin
              @server_url.match(/:(\d+)/)[1]
            rescue StandardError
              DEFAULT_TDD_PORT.to_s
            end
            dashboard_url = "http://localhost:#{port}/dashboard"

            warn "⚠️  Visual diff: #{comp['name']} (#{diff_percent}%) → #{dashboard_url}"

            return {
              success: true,
              status: 'failed',
              name: comp['name'],
              diffPercentage: comp['diffPercentage']
            }
          end

          raise Error,
                "Screenshot failed: #{response.code} #{response.message} - #{error_data['error'] || 'Unknown error'}"
        end

        body = JSON.parse(response.body)
        if body['tddMode'] && %w[diff failed].include?(body['status']) && fail_on_diff?
          raise Error,
                "Visual diff detected for \"#{body['name'] || name}\" (#{body['diffPercentage'] || 0}% difference)"
        end

        body
      rescue Error => e
        # Re-raise Vizzly errors (like visual diffs)
        raise if e.message.include?('Visual diff')

        warn "Vizzly screenshot failed for #{name}: #{e.message}"

        if e.message.include?('Connection refused') || e.is_a?(Errno::ECONNREFUSED)
          warn "Server URL: #{@server_url}/screenshot"
          warn 'This usually means the Vizzly server is not running or not accessible'
          warn 'Check that the server is started and the port is correct'
        elsif e.message.include?('404') || e.message.include?('Not Found')
          warn "Server URL: #{@server_url}/screenshot"
          warn 'The screenshot endpoint was not found - check server configuration'
        end

        # Disable the SDK after first failure to prevent spam
        disable!('failure')

        nil
      rescue Net::OpenTimeout
        warn "Vizzly connection timed out for #{name}: couldn't connect within 10s"
        warn "Server URL: #{@server_url}/screenshot"
        warn 'This usually means the server is unreachable (firewall, network issue, or wrong host)'
        disable!('failure')
        nil
      rescue Net::ReadTimeout
        warn "Vizzly request timed out for #{name}: no response within 30s"
        warn "Server URL: #{@server_url}/screenshot"
        warn 'The server may be overloaded or processing is taking too long'
        disable!('failure')
        nil
      rescue StandardError => e
        warn "Vizzly screenshot failed for #{name}: #{e.message}"
        disable!('failure')
        nil
      end
    end

    # Wait for all queued screenshots to be processed
    # (Simple client doesn't need explicit flushing)
    #
    # @return [true]
    def flush
      true
    end

    # Check if the client is ready to capture screenshots
    #
    # @return [Boolean]
    def ready?
      !disabled? && !@server_url.nil?
    end

    # Disable screenshot capture
    #
    # @param reason [String] Optional reason for disabling
    def disable!(reason = 'disabled')
      @disabled = true
      return if reason == 'disabled'

      warn "Vizzly SDK disabled due to #{reason}. Screenshots will be skipped for the remainder of this session."
    end

    # Check if screenshot capture is disabled
    #
    # @return [Boolean]
    def disabled?
      @disabled
    end

    # Get client information
    #
    # @return [Hash] Client state information
    def info
      {
        enabled: !disabled?,
        server_url: @server_url,
        serverUrl: @server_url,
        ready: ready?,
        build_id: ENV.fetch('VIZZLY_BUILD_ID', nil),
        buildId: ENV.fetch('VIZZLY_BUILD_ID', nil),
        disabled: disabled?,
        fail_on_diff: fail_on_diff?,
        failOnDiff: fail_on_diff?
      }
    end

    private

    def normalize_options(options)
      options.transform_keys { |key| key.is_a?(String) ? key.to_sym : key }
    end

    def option_value(options, *keys)
      keys.each do |key|
        return options[key] if options.key?(key)
      end

      nil
    end

    def normalize_screenshot_options(options)
      threshold = options[:threshold]
      min_cluster_size = option_value(options, :min_cluster_size, :minClusterSize)
      full_page = options.key?(:full_page) ? options[:full_page] : options[:fullPage]
      build_id = option_value(options, :build_id, :buildId)
      request_timeout = option_value(options, :request_timeout, :requestTimeout)
      properties = options[:properties] || {}

      {
        build_id: build_id,
        request_timeout: request_timeout,
        properties: properties,
        threshold: threshold,
        minClusterSize: min_cluster_size,
        fullPage: full_page
      }
    end

    def warn_once(message)
      return if @warned

      warn message
      @warned = true
    end

    def inherited_local_server?
      return false unless @server_url && @server_url == ENV['VIZZLY_SERVER_URL']

      uri = URI(@server_url)
      uri.scheme == 'http' && %w[localhost 127.0.0.1].include?(uri.host)
    end

    def capture_token
      uri = URI(@server_url)
      return unless uri.scheme == 'http' && %w[localhost 127.0.0.1].include?(uri.host)

      token = ENV.fetch('VIZZLY_CAPTURE_TOKEN', nil) if @server_url == ENV['VIZZLY_SERVER_URL']
      token = nil unless token&.match?(/\A[a-f0-9]{64}\z/)
      token || private_token(uri.port, nil)
    end

    def private_token(port, project)
      home = File.expand_path(ENV.fetch('VIZZLY_HOME', '~/.vizzly'))
      path = File.join(home, 'capture', "#{port}.json")
      return if File.symlink?(home) || File.symlink?(File.dirname(path))

      stat = File.lstat(path)
      return unless stat.file? && stat.owned? && stat.nlink == 1 && stat.mode.nobits?(0o077)

      session = JSON.parse(File.read(path))
      return unless session.is_a?(Hash) && (!project || session['project'] == File.realpath(project))

      token = session['token']
      token if token.is_a?(String) && token.match?(/\A[a-f0-9]{64}\z/)
    rescue JSON::ParserError, SystemCallError
      nil
    end

    def verify_capture_server(http)
      challenge = SecureRandom.hex(16)
      request = Net::HTTP::Head.new('/__vizzly/capture')
      request['X-Vizzly-Challenge'] = challenge
      response = http.request(request)
      expected = OpenSSL::HMAC.hexdigest('SHA256', @capture_token, challenge)
      return if response.code == '204' && response['X-Vizzly-Proof'] == expected

      raise Error, 'Could not verify the local Vizzly server. Restart it with the current CLI.'
    end

    # Discover Vizzly server URL from environment or auto-discovery
    def discover_server_url
      # First check environment variable
      return ENV['VIZZLY_SERVER_URL'] if ENV['VIZZLY_SERVER_URL']

      # Then try auto-discovery
      auto_discover_tdd_server
    end

    def fail_on_diff?
      return @configured_fail_on_diff unless @configured_fail_on_diff.nil?

      env_value = ENV.fetch('VIZZLY_FAIL_ON_DIFF', '').downcase
      return true if %w[true 1].include?(env_value)

      @server_info && @server_info['failOnDiff'] == true
    end

    def project_server(dir)
      path = File.join(dir, '.vizzly', 'server.json')
      return if File.symlink?(File.dirname(path)) || File.symlink?(path) || !File.file?(path)

      info = JSON.parse(File.read(path))
      return unless info.is_a?(Hash)

      port = info['port'].to_s
      info if port.match?(/\A\d{1,5}\z/) && port.to_i.between?(1, 65_535)
    rescue JSON::ParserError, SystemCallError
      nil
    end

    def auto_discover_tdd_server
      dir = Dir.pwd
      until dir == File.dirname(dir)
        info = project_server(dir)
        if info
          port = info['port'].to_i
          @capture_token = private_token(port, dir)
          # Don't send this project's screenshots to a parent project's server.
          unless @capture_token
            @unverified_server = true
            return nil
          end
          @server_info = info
          return "http://localhost:#{port}"
        end

        dir = File.dirname(dir)
      end

      nil
    end
  end

  class << self
    # Get or create the shared client instance
    #
    # @return [Client]
    def client
      @client ||= Client.new
    end

    # Take a screenshot using the shared client
    #
    # @see Client#screenshot
    def screenshot(name, image_data, options = {})
      client.screenshot(name, image_data, options)
    end

    # Flush the shared client
    #
    # @see Client#flush
    def flush
      client.flush
    end

    # Check if the shared client is ready
    #
    # @see Client#ready?
    def ready?
      client.ready?
    end

    # Reset the shared client (useful for testing)
    def reset!
      @client = nil
    end
  end
end
