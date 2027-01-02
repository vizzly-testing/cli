# frozen_string_literal: true

require 'minitest/autorun'
require 'json'
require 'fileutils'
require 'tmpdir'
require_relative '../lib/vizzly'

class VizzlyTest < Minitest::Test # rubocop:disable Metrics/ClassLength
  def setup
    Vizzly.reset!
    @original_dir = Dir.pwd
    @temp_dir = Dir.mktmpdir
    Dir.chdir(@temp_dir)
    @original_home = ENV.fetch('VIZZLY_HOME', nil)
    @original_server_url = ENV.delete('VIZZLY_SERVER_URL')
    @original_token = ENV.delete('VIZZLY_CAPTURE_TOKEN')
    ENV['VIZZLY_HOME'] = File.join(@temp_dir, 'private')
  end

  def teardown
    ENV['VIZZLY_HOME'] = @original_home
    ENV['VIZZLY_SERVER_URL'] = @original_server_url
    ENV['VIZZLY_CAPTURE_TOKEN'] = @original_token
    Dir.chdir(@original_dir)
    FileUtils.rm_rf(@temp_dir)
  end

  def register_session
    directory = File.join(ENV.fetch('VIZZLY_HOME'), 'capture')
    FileUtils.mkdir_p(directory)
    session = JSON.generate({ project: Dir.pwd, token: 'a' * 64 })
    File.write(File.join(directory, '47392.json'), session, perm: 0o600)
  end

  def test_discovery_ignores_an_unregistered_port
    FileUtils.mkdir_p('.vizzly')
    File.write('.vizzly/server.json', JSON.generate({ port: 47_392 }))
    refute Vizzly::Client.new.ready?
  end

  def test_unverified_server_warns_only_when_capture_is_attempted
    FileUtils.mkdir_p('.vizzly')
    File.write('.vizzly/server.json', JSON.generate({ port: 47_392 }))
    client = Vizzly::Client.new

    _, warnings = capture_io do
      refute client.ready?
      assert_nil client.server_url
    end
    assert_empty warnings

    _, warnings = capture_io do
      assert_nil client.screenshot('first', 'image')
      assert_nil client.screenshot('second', 'image')
    end
    assert_match(/could not verify the local TDD server/, warnings)
    assert_match(/Upgrade the CLI and restart.*rerun/, warnings)
    assert_equal 1, warnings.lines.count
  end

  def test_unverified_project_does_not_fall_back_to_parent_session
    register_session
    FileUtils.mkdir_p('.vizzly')
    File.write('.vizzly/server.json', JSON.generate({ port: 47_392 }))
    FileUtils.mkdir_p('child/.vizzly')
    File.write('child/.vizzly/server.json', JSON.generate({ port: 47_393 }))
    Dir.chdir('child')

    client = Vizzly::Client.new
    refute client.ready?
    assert_nil client.server_url
  end

  def test_auto_discovery
    register_session
    # Create .vizzly/server.json
    FileUtils.mkdir_p('.vizzly')
    File.write('.vizzly/server.json', JSON.generate({ port: 47_392 }))

    client = Vizzly::Client.new
    assert_equal 'http://localhost:47392', client.server_url
  end

  def test_invalid_discovery_ports_are_ignored
    FileUtils.mkdir_p('.vizzly')
    [0, 65_536, 'invalid', [47_392]].each do |port|
      File.write('.vizzly/server.json', JSON.generate({ port: port }))
      assert_nil Vizzly::Client.new.server_url
    end
  end

  def test_auto_discovery_in_parent_directory
    register_session
    # Create .vizzly/server.json in temp dir
    FileUtils.mkdir_p('.vizzly')
    File.write('.vizzly/server.json', JSON.generate({ port: 47_392 }))

    # Create subdirectory and change to it
    FileUtils.mkdir_p('subdir')
    Dir.chdir('subdir')

    client = Vizzly::Client.new
    assert_equal 'http://localhost:47392', client.server_url
  end

  def test_unverified_inherited_local_url_is_skipped
    ENV['VIZZLY_SERVER_URL'] = 'http://localhost:9999'
    client = Vizzly::Client.new

    _, warnings = capture_io do
      refute client.ready?
      assert_nil client.server_url
    end
    assert_empty warnings

    _, warnings = capture_io do
      assert_nil client.screenshot('first', 'image')
      assert_nil client.screenshot('second', 'image')
    end
    assert_match(/Upgrade the CLI and restart.*rerun/, warnings)
    assert_equal 1, warnings.lines.count
  end

  def test_inherited_local_url_uses_private_session
    register_session
    ENV['VIZZLY_SERVER_URL'] = 'http://localhost:47392'

    client = Vizzly::Client.new
    assert client.ready?
    assert_equal 'http://localhost:47392', client.server_url
  end

  def test_inherited_local_url_accepts_a_valid_session_token
    ENV['VIZZLY_SERVER_URL'] = 'http://127.0.0.1:9999'
    ENV['VIZZLY_CAPTURE_TOKEN'] = 'b' * 64
    client = Vizzly::Client.new
    assert client.ready?
    assert_equal ENV.fetch('VIZZLY_SERVER_URL'), client.server_url
  end

  def test_invalid_inherited_token_does_not_enable_capture
    ENV['VIZZLY_SERVER_URL'] = 'http://localhost:9999'
    ENV['VIZZLY_CAPTURE_TOKEN'] = 'invalid'
    refute Vizzly::Client.new.ready?
  end

  def test_custom_endpoints_remain_available
    ENV['VIZZLY_SERVER_URL'] = 'https://example.test'
    assert_equal 'https://example.test', Vizzly::Client.new.server_url

    ENV['VIZZLY_SERVER_URL'] = 'http://localhost:9999'
    client = Vizzly::Client.new(server_url: 'http://localhost:9998')
    assert_equal 'http://localhost:9998', client.server_url
    assert client.ready?
  end

  def test_ready_when_server_url_available
    register_session
    FileUtils.mkdir_p('.vizzly')
    File.write('.vizzly/server.json', JSON.generate({ port: 47_392 }))

    client = Vizzly::Client.new
    assert client.ready?
  end

  def test_not_ready_without_server_url
    client = Vizzly::Client.new
    refute client.ready?
  end

  def test_disabled_by_environment
    register_session
    ENV['VIZZLY_ENABLED'] = 'false'
    ENV['VIZZLY_SERVER_URL'] = 'http://localhost:47392'

    client = Vizzly::Client.new
    refute client.ready?
    assert_nil client.screenshot('test', 'fake_image_data')
  ensure
    ENV.delete('VIZZLY_ENABLED')
  end

  def test_disabled_after_disable
    client = Vizzly::Client.new
    refute client.disabled?

    client.disable!
    assert client.disabled?
  end

  def test_screenshot_returns_nil_when_no_server
    client = Vizzly::Client.new
    result = client.screenshot('test', 'fake_image_data')
    assert_nil result
  end

  def test_info_returns_hash
    client = Vizzly::Client.new
    info = client.info

    assert_kind_of Hash, info
    assert_includes info, :enabled
    assert_includes info, :server_url
    assert_includes info, :ready
    assert_includes info, :build_id
    assert_includes info, :disabled
    assert_includes info, :fail_on_diff
    assert_includes info, :failOnDiff
  end

  def test_info_exposes_configured_fail_on_diff
    enabled_client = Vizzly::Client.new(fail_on_diff: true)
    disabled_client = Vizzly::Client.new(fail_on_diff: false)

    assert_equal true, enabled_client.info[:fail_on_diff]
    assert_equal true, enabled_client.info[:failOnDiff]
    assert_equal false, disabled_client.info[:fail_on_diff]
    assert_equal false, disabled_client.info[:failOnDiff]
  end

  def test_info_exposes_environment_fail_on_diff
    ENV['VIZZLY_FAIL_ON_DIFF'] = '1'

    client = Vizzly::Client.new

    assert_equal true, client.info[:fail_on_diff]
    assert_equal true, client.info[:failOnDiff]
  ensure
    ENV.delete('VIZZLY_FAIL_ON_DIFF')
  end

  def test_module_level_screenshot
    # Should not raise even without server
    result = Vizzly.screenshot('test', 'fake_data')
    assert_nil result
  end

  def test_module_level_ready
    refute Vizzly.ready?
  end

  def test_flush
    client = Vizzly::Client.new
    assert client.flush
    assert Vizzly.flush
  end

  def test_fail_on_diff_raises_for_current_tdd_response_shape
    original_start = Net::HTTP.method(:start)
    response = Net::HTTPOK.new('1.1', '200', 'OK')
    response_body = JSON.generate(
      success: true,
      tddMode: true,
      status: 'diff',
      name: 'homepage',
      diffPercentage: 5.2
    )
    response.define_singleton_method(:body) { response_body }
    Net::HTTP.define_singleton_method(:start) do |_host, _port, **_options|
      response
    end
    ENV['VIZZLY_FAIL_ON_DIFF'] = 'true'

    client = Vizzly::Client.new(
      server_url: 'http://localhost:47392'
    )
    assert_raises(Vizzly::Error) do
      client.screenshot('homepage', 'fake_image_data')
    end
  ensure
    ENV.delete('VIZZLY_FAIL_ON_DIFF')
    Net::HTTP.define_singleton_method(:start, original_start)
  end

  def test_fail_on_diff_raises_for_legacy_422_tdd_response_shape
    original_start = Net::HTTP.method(:start)
    response = Net::HTTPUnprocessableEntity.new('1.1', '422', 'Unprocessable Entity')
    response_body = JSON.generate(
      tddMode: true,
      comparison: {
        name: 'homepage',
        diffPercentage: 5.2
      }
    )
    response.define_singleton_method(:body) { response_body }
    Net::HTTP.define_singleton_method(:start) do |_host, _port, **_options|
      response
    end
    ENV['VIZZLY_FAIL_ON_DIFF'] = 'true'

    client = Vizzly::Client.new(
      server_url: 'http://localhost:47392'
    )
    assert_raises(Vizzly::Error) do
      client.screenshot('homepage', 'fake_image_data')
    end
  ensure
    ENV.delete('VIZZLY_FAIL_ON_DIFF')
    Net::HTTP.define_singleton_method(:start, original_start)
  end

  def test_server_json_fail_on_diff_raises_for_current_tdd_response_shape
    register_session
    FileUtils.mkdir_p('.vizzly')
    File.write(
      '.vizzly/server.json',
      JSON.generate({ port: 47_392, failOnDiff: true })
    )

    original_start = Net::HTTP.method(:start)
    response = Net::HTTPOK.new('1.1', '200', 'OK')
    response_body = JSON.generate(
      success: true,
      tddMode: true,
      status: 'diff',
      name: 'homepage',
      diffPercentage: 5.2
    )
    response.define_singleton_method(:body) { response_body }
    Net::HTTP.define_singleton_method(:start) do |_host, _port, **_options|
      response
    end

    client = Vizzly::Client.new
    assert_raises(Vizzly::Error) do
      client.screenshot('homepage', 'fake_image_data')
    end
  ensure
    Net::HTTP.define_singleton_method(:start, original_start)
  end

  def test_screenshot_serializes_fractional_threshold_separately_from_properties
    captured_body = nil
    original_start = Net::HTTP.method(:start)
    response = Net::HTTPOK.new('1.1', '200', 'OK')
    response.define_singleton_method(:body) { JSON.generate(status: 'match') }
    fake_http = Object.new
    fake_http.define_singleton_method(:request) do |request|
      captured_body = JSON.parse(request.body)
      response
    end

    Net::HTTP.define_singleton_method(:start) do |_host, _port, **_options, &block|
      block.call(fake_http)
    end

    client = Vizzly::Client.new(server_url: 'http://localhost:47392')
    result = client.screenshot(
      'fractional-threshold',
      'fake_image_data',
      threshold: 1.5
    )

    assert_equal 'match', result['status']
    assert_equal 1.5, captured_body['threshold']
    refute_includes captured_body['properties'], 'threshold'
  ensure
    Net::HTTP.define_singleton_method(:start, original_start)
  end

  def test_screenshot_serializes_browser_and_nested_viewport_properties
    captured_body = nil
    original_start = Net::HTTP.method(:start)
    response = Net::HTTPOK.new('1.1', '200', 'OK')
    response.define_singleton_method(:body) { JSON.generate(status: 'match') }
    fake_http = Object.new
    fake_http.define_singleton_method(:request) do |request|
      captured_body = JSON.parse(request.body)
      response
    end
    Net::HTTP.define_singleton_method(:start) do |_host, _port, **_options, &block|
      block.call(fake_http)
    end

    client = Vizzly::Client.new(server_url: 'http://localhost:47392')
    result = client.screenshot(
      'responsive-homepage',
      'fake_image_data',
      properties: {
        browser: 'chrome',
        viewport: { width: 1920, height: 1080 }
      }
    )

    assert_equal 'match', result['status']
    assert_equal 'chrome', captured_body['properties']['browser']
    assert_equal 1920, captured_body['properties']['viewport']['width']
    assert_equal 1080, captured_body['properties']['viewport']['height']
  ensure
    Net::HTTP.define_singleton_method(:start, original_start)
  end

  def test_screenshot_accepts_string_keys_and_preserves_zero_values
    captured_body = nil
    captured_options = nil
    original_start = Net::HTTP.method(:start)
    response = Net::HTTPOK.new('1.1', '200', 'OK')
    response.define_singleton_method(:body) { JSON.generate(status: 'match') }
    fake_http = Object.new
    fake_http.define_singleton_method(:request) do |request|
      captured_body = JSON.parse(request.body)
      response
    end
    Net::HTTP.define_singleton_method(:start) do |_host, _port, **options, &block|
      captured_options = options
      block.call(fake_http)
    end

    client = Vizzly::Client.new(server_url: 'http://localhost:47392')
    result = client.screenshot(
      'string-key-options',
      'fake_image_data',
      'buildId' => 'build-from-call',
      'requestTimeout' => 0,
      'minClusterSize' => 0,
      'properties' => {
        'browser' => 'chrome',
        'viewport' => { 'width' => 1920, 'height' => 1080 }
      }
    )

    assert_equal 'match', result['status']
    assert_equal 0, captured_options[:read_timeout]
    assert_equal 'build-from-call', captured_body['buildId']

    properties = captured_body['properties']
    assert_equal 'chrome', properties['browser']
    assert_equal 0, captured_body['minClusterSize']
    refute_includes properties, 'minClusterSize'
    assert_equal 1920, properties['viewport']['width']
    assert_equal 1080, properties['viewport']['height']
    refute_includes properties, 'buildId'
  ensure
    Net::HTTP.define_singleton_method(:start, original_start)
  end

  def test_screenshot_preserves_option_shaped_user_properties_without_promoting_them
    captured_body = nil
    original_start = Net::HTTP.method(:start)
    response = Net::HTTPOK.new('1.1', '200', 'OK')
    response.define_singleton_method(:body) { JSON.generate(status: 'match') }
    fake_http = Object.new
    fake_http.define_singleton_method(:request) do |request|
      captured_body = JSON.parse(request.body)
      response
    end
    Net::HTTP.define_singleton_method(:start) do |_host, _port, **_options, &block|
      block.call(fake_http)
    end

    client = Vizzly::Client.new(server_url: 'http://localhost:47392')
    capture_io do
      client.screenshot(
        'reserved-properties',
        'fake_image_data',
        properties: {
          theme: 'dark',
          threshold: 1.5,
          minClusterSize: 3,
          buildId: 'build-from-properties'
        }
      )
    end

    refute_equal 'build-from-properties', captured_body['buildId']
    assert_equal 'dark', captured_body['properties']['theme']
    assert_equal 1.5, captured_body['properties']['threshold']
    assert_equal 3, captured_body['properties']['minClusterSize']
    assert_equal 'build-from-properties', captured_body['properties']['buildId']
    refute_includes captured_body, 'warnings'
  ensure
    Net::HTTP.define_singleton_method(:start, original_start)
  end
end
