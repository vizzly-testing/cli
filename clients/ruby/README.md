# Vizzly Ruby client

Send screenshots from your Ruby tests to Vizzly to catch UI changes.

## Upgrade to 0.4.0

Stop any running TDD server with `pnpm exec vizzly tdd stop`. Set
`gem 'vizzly', '~> 0.4.0'` in your Gemfile, then run these in your project.

```bash
pnpm add -D @vizzly-testing/cli@0.42.0
bundle update vizzly
pnpm exec vizzly tdd start --open
```

Restart your tests and check that a screenshot shows up. If you install
the gem directly, use `gem install vizzly -v 0.4.0` instead of Bundler.

## Install

You need Ruby 3.0+ and the [Vizzly CLI](../../README.md#get-started) for local
review.

Add `gem 'vizzly'` to your Gemfile and run `bundle install`, or install directly:

```bash
gem install vizzly
```

## Capture a screenshot

Start `pnpm exec vizzly tdd start --open` for local review, then call the client from your
test:

```ruby
require 'vizzly'

Vizzly.screenshot('homepage', File.binread('screenshot.png'))
```

With RSpec and Capybara's Selenium driver:

```ruby
RSpec.describe 'Homepage', type: :feature do
  it 'displays the homepage correctly' do
    visit '/'
    expect(page).to have_content('Welcome')

    Vizzly.screenshot('homepage', page.driver.browser.screenshot_as(:png))
  end
end
```

## Options

```ruby
Vizzly.screenshot('checkout', image_data,
  properties: { browser: 'chrome', theme: 'dark', locale: 'en-US' },
  threshold: 5,
  min_cluster_size: 3,
  full_page: true,
  build_id: 'build_123',
  request_timeout: 60_000
)
```

Options use snake_case. The camelCase aliases `minClusterSize`, `fullPage`,
`buildId`, and `requestTimeout` also work. Timeouts are in milliseconds:
`60_000` is one minute.

To make a client fail on local diffs:

```ruby
client = Vizzly::Client.new(fail_on_diff: true)
client.screenshot('login-form', image_data)
puts client.ready?
puts client.info
```

## Connection settings

The client looks for `.vizzly/server.json` in the current folder and its
parents to find your TDD server. It checks the private session created by the
CLI before sending an image. Run the CLI and tests as the same user. If you
set `VIZZLY_HOME`, use the same directory for both.

If the gem can't verify the local server, it skips capture and prints
upgrade steps once. You don't need to set a local token.

You can also use these environment variables:

| Variable | What it does |
| --- | --- |
| `VIZZLY_SERVER_URL` | The CLI sets this automatically. A local URL alone cannot authenticate a session. |
| `VIZZLY_BUILD_ID` | Group screenshots under a build ID. |
| `VIZZLY_FAIL_ON_DIFF` | Set `true` or `1` to raise on local visual diffs. |

## Development

From `clients/ruby`:

```bash
ruby test/vizzly_test.rb
```

[Issues and PRs](https://github.com/vizzly-testing/cli) welcome. MIT licensed.
