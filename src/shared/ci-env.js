/**
 * CI Environment Detection
 *
 * Generic functions to extract git and PR information from any CI provider
 */

import { readFileSync } from 'node:fs';

// Cache for GitHub Actions event payload to avoid re-reading the file
let _githubEventCache = null;

/**
 * Read and parse the GitHub Actions event payload from GITHUB_EVENT_PATH.
 *
 * GitHub Actions sets GITHUB_EVENT_PATH to a file containing the full webhook
 * payload that triggered the workflow. This is essential for pull_request and
 * pull_request_target events because GITHUB_SHA points to a merge commit,
 * not the actual head commit.
 *
 * @returns {Object} Parsed event payload or empty object on failure
 */
export function getGitHubEvent() {
  if (_githubEventCache !== null) {
    return _githubEventCache;
  }

  let eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) {
    _githubEventCache = {};
    return _githubEventCache;
  }

  try {
    let content = readFileSync(eventPath, 'utf8');
    _githubEventCache = JSON.parse(content);
  } catch {
    // File doesn't exist or invalid JSON - fail silently with empty object
    _githubEventCache = {};
  }

  return _githubEventCache;
}

/**
 * Reset the GitHub event cache. Useful for testing.
 */
export function resetGitHubEventCache() {
  _githubEventCache = null;
}

/**
 * Get the branch name from CI environment variables
 * @returns {string|null} Branch name or null if not available
 */
export function getBranch() {
  return (
    process.env.VIZZLY_BRANCH || // Vizzly override
    process.env.GITHUB_HEAD_REF || // GitHub Actions (for PRs)
    process.env.GITHUB_REF_NAME || // GitHub Actions (for pushes)
    process.env.CI_MERGE_REQUEST_SOURCE_BRANCH_NAME || // GitLab CI merge requests
    process.env.CI_EXTERNAL_PULL_REQUEST_SOURCE_BRANCH_NAME ||
    process.env.CI_COMMIT_REF_NAME || // GitLab CI
    process.env.CIRCLE_BRANCH || // CircleCI
    process.env.TRAVIS_PULL_REQUEST_BRANCH ||
    process.env.TRAVIS_BRANCH || // Travis CI
    process.env.BUILDKITE_BRANCH || // Buildkite
    process.env.DRONE_SOURCE_BRANCH ||
    process.env.DRONE_BRANCH || // Drone CI
    process.env.CHANGE_BRANCH ||
    process.env.ghprbSourceBranch ||
    process.env.BRANCH_NAME || // Jenkins
    process.env.GIT_BRANCH || // Jenkins (alternative)
    process.env.BITBUCKET_BRANCH || // Bitbucket Pipelines
    process.env.WERCKER_GIT_BRANCH || // Wercker
    process.env.APPVEYOR_PULL_REQUEST_HEAD_REPO_BRANCH ||
    process.env.APPVEYOR_REPO_BRANCH || // AppVeyor
    process.env.SYSTEM_PULLREQUEST_SOURCEBRANCH?.replace(
      /^refs\/heads\//,
      ''
    ) ||
    process.env.BUILD_SOURCEBRANCH?.replace(/^refs\/heads\//, '') || // Azure DevOps
    process.env.CODEBUILD_WEBHOOK_HEAD_REF?.replace(/^refs\/heads\//, '') || // AWS CodeBuild
    process.env.SEMAPHORE_GIT_WORKING_BRANCH ||
    process.env.SEMAPHORE_GIT_BRANCH || // Semaphore
    null
  );
}

/**
 * Get the commit SHA reported by CI. Prefer the PR source SHA when the
 * provider exposes it separately from the checked-out merge commit.
 * @returns {string|null} Commit SHA or null if not available
 */
export function getCommit() {
  let env = process.env;
  let override = env.VIZZLY_COMMIT_SHA || env.VIZZLY_PR_HEAD_SHA;
  if (override) return override;

  let provider = getCIProvider();
  if (provider === 'github-actions') {
    return getGitHubEvent().pull_request?.head?.sha || env.GITHUB_SHA || null;
  }

  let commits = {
    'gitlab-ci':
      env.CI_EXTERNAL_PULL_REQUEST_SOURCE_BRANCH_SHA ||
      env.CI_MERGE_REQUEST_SOURCE_BRANCH_SHA ||
      env.CI_COMMIT_SHA,
    circleci: env.CIRCLE_SHA1,
    'travis-ci': env.TRAVIS_PULL_REQUEST_SHA || env.TRAVIS_COMMIT,
    buildkite:
      env.BUILDKITE_COMMIT_RESOLVED ||
      (env.BUILDKITE_COMMIT !== 'HEAD' && env.BUILDKITE_COMMIT),
    'drone-ci': env.DRONE_COMMIT_SHA,
    jenkins: env.ghprbActualCommit || env.GIT_COMMIT,
    'bitbucket-pipelines': env.BITBUCKET_COMMIT,
    wercker: env.WERCKER_GIT_COMMIT,
    appveyor: env.APPVEYOR_PULL_REQUEST_HEAD_COMMIT || env.APPVEYOR_REPO_COMMIT,
    'azure-devops':
      env.SYSTEM_PULLREQUEST_SOURCECOMMITID || env.BUILD_SOURCEVERSION,
    'aws-codebuild': env.CODEBUILD_RESOLVED_SOURCE_VERSION,
    semaphore: env.SEMAPHORE_GIT_PR_SHA || env.SEMAPHORE_GIT_SHA,
    'heroku-ci': env.HEROKU_TEST_RUN_COMMIT_VERSION,
  };

  let commit =
    provider === 'unknown'
      ? Object.values(commits).find(Boolean)
      : commits[provider];
  return commit || env.COMMIT_SHA || env.HEAD_COMMIT || env.SHA || null;
}

/**
 * Get the commit message from CI environment variables.
 *
 * For GitHub Actions pull_request events, the checkout is a synthetic merge
 * commit whose message is "Merge <sha> into <sha>", so the PR title from the
 * event payload is used instead.
 *
 * @returns {string|null} Commit message or null if not available
 */
export function getCommitMessage() {
  if (process.env.VIZZLY_COMMIT_MESSAGE) {
    return process.env.VIZZLY_COMMIT_MESSAGE;
  }

  if (process.env.GITHUB_ACTIONS) {
    let title = getGitHubEvent().pull_request?.title;
    if (title) return title;
  }

  return (
    process.env.CI_COMMIT_MESSAGE || // GitLab CI
    process.env.TRAVIS_COMMIT_MESSAGE || // Travis CI
    process.env.BUILDKITE_MESSAGE || // Buildkite
    process.env.DRONE_COMMIT_MESSAGE || // Drone CI
    process.env.APPVEYOR_REPO_COMMIT_MESSAGE || // AppVeyor
    process.env.COMMIT_MESSAGE || // Generic
    null
  );
}

/**
 * Parse a "Name <email>" author string (GitLab's CI_COMMIT_AUTHOR format)
 * @param {string|undefined} value - Author string
 * @returns {{ name: string|null, email: string|null }}
 */
function parseAuthorString(value) {
  let match = value?.match(/^(.*?)\s*<([^>]*)>\s*$/);
  if (!match) return { name: value?.trim() || null, email: null };
  return { name: match[1] || null, email: match[2] || null };
}

/**
 * Get the commit author from CI environment variables
 * @returns {{ name: string|null, email: string|null }} Author name and email
 */
export function getCommitAuthor() {
  let gitlab = parseAuthorString(process.env.CI_COMMIT_AUTHOR);

  return {
    name: process.env.VIZZLY_COMMIT_AUTHOR_NAME || gitlab.name || null,
    email: process.env.VIZZLY_COMMIT_AUTHOR_EMAIL || gitlab.email || null,
  };
}

function parsePullRequestNumber(value) {
  if (!/^\d+$/.test(value)) {
    return null;
  }

  let number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

/**
 * Get the pull request number from CI environment variables
 * @returns {number|null} PR number or null if not available/not a PR
 */
export function getPullRequestNumber() {
  // Check VIZZLY override first
  if (process.env.VIZZLY_PR_NUMBER) {
    return parsePullRequestNumber(process.env.VIZZLY_PR_NUMBER);
  }

  if (process.env.GITHUB_ACTIONS) {
    let event = getGitHubEvent();
    if (event.pull_request && event.number)
      return parsePullRequestNumber(event.number);
    if (process.env.GITHUB_EVENT_NAME === 'pull_request') {
      let match = process.env.GITHUB_REF?.match(
        /^refs\/pull\/(\d+)\/(?:merge|head)$/
      );
      if (match) return parsePullRequestNumber(match[1]);
    }
  }

  // GitLab's instance-wide MR ID differs from the number shown in the project.
  let gitLabPullRequest =
    process.env.CI_EXTERNAL_PULL_REQUEST_IID ||
    process.env.CI_MERGE_REQUEST_IID ||
    process.env.CI_MERGE_REQUEST_ID;
  if (gitLabPullRequest) return parsePullRequestNumber(gitLabPullRequest);

  // CircleCI - extract from PR URL
  if (process.env.CIRCLE_PULL_REQUEST) {
    let prMatch = process.env.CIRCLE_PULL_REQUEST.match(/\/pull\/(\d+)$/);
    if (prMatch?.[1]) return parsePullRequestNumber(prMatch[1]);
  }

  // Travis CI
  if (
    process.env.TRAVIS_PULL_REQUEST &&
    process.env.TRAVIS_PULL_REQUEST !== 'false'
  ) {
    return parsePullRequestNumber(process.env.TRAVIS_PULL_REQUEST);
  }

  // Buildkite
  if (
    process.env.BUILDKITE_PULL_REQUEST &&
    process.env.BUILDKITE_PULL_REQUEST !== 'false'
  ) {
    return parsePullRequestNumber(process.env.BUILDKITE_PULL_REQUEST);
  }

  // Drone CI
  if (process.env.DRONE_PULL_REQUEST) {
    return parsePullRequestNumber(process.env.DRONE_PULL_REQUEST);
  }

  let jenkinsPullRequest =
    process.env.ghprbPullId ||
    (process.env.JENKINS_URL && process.env.CHANGE_ID);
  if (jenkinsPullRequest) return parsePullRequestNumber(jenkinsPullRequest);

  let azurePullRequest =
    process.env.SYSTEM_PULLREQUEST_PULLREQUESTNUMBER ||
    process.env.SYSTEM_PULLREQUEST_PULLREQUESTID;
  if (azurePullRequest) return parsePullRequestNumber(azurePullRequest);

  // AppVeyor
  if (process.env.APPVEYOR_PULL_REQUEST_NUMBER) {
    return parsePullRequestNumber(process.env.APPVEYOR_PULL_REQUEST_NUMBER);
  }

  let codeBuildPullRequest =
    process.env.CODEBUILD_WEBHOOK_TRIGGER?.match(/^pr\/(\d+)$/);
  return parsePullRequestNumber(
    process.env.BITBUCKET_PR_ID ||
      process.env.SEMAPHORE_GIT_PR_NUMBER ||
      codeBuildPullRequest?.[1]
  );
}

/**
 * Get the PR head SHA from CI environment variables.
 *
 * Uses the same provider metadata as the uploaded build commit.
 * @returns {string|null} PR head SHA or null if not available
 */
export function getPullRequestHeadSha() {
  // Vizzly override always takes priority
  if (process.env.VIZZLY_PR_HEAD_SHA) {
    return process.env.VIZZLY_PR_HEAD_SHA;
  }

  return getCommit();
}

/**
 * Get the PR base SHA from CI environment variables.
 *
 * For GitHub Actions, this reads from the event payload to get the base
 * branch SHA that the PR is targeting.
 *
 * @returns {string|null} PR base SHA or null if not available
 */
export function getPullRequestBaseSha() {
  // Vizzly override always takes priority
  if (process.env.VIZZLY_PR_BASE_SHA) {
    return process.env.VIZZLY_PR_BASE_SHA;
  }

  // GitHub Actions: extract from event payload
  if (process.env.GITHUB_ACTIONS) {
    let event = getGitHubEvent();
    if (event.pull_request?.base?.sha) {
      return event.pull_request.base.sha;
    }
  }

  // Other CI providers
  return (
    process.env.CI_MERGE_REQUEST_TARGET_BRANCH_SHA || // GitLab CI
    null // Most CIs don't provide this
  );
}

/**
 * Get the PR head ref (branch) from CI environment variables
 * @returns {string|null} PR head ref or null if not available
 */
export function getPullRequestHeadRef() {
  return (
    process.env.VIZZLY_PR_HEAD_REF || // Vizzly override
    process.env.GITHUB_HEAD_REF || // GitHub Actions
    process.env.CI_MERGE_REQUEST_SOURCE_BRANCH_NAME || // GitLab CI
    process.env.TRAVIS_PULL_REQUEST_BRANCH || // Travis CI
    process.env.DRONE_SOURCE_BRANCH || // Drone CI
    process.env.ghprbSourceBranch || // Jenkins
    process.env.SYSTEM_PULLREQUEST_SOURCEBRANCH?.replace(
      /^refs\/heads\//,
      ''
    ) || // Azure DevOps
    process.env.APPVEYOR_PULL_REQUEST_HEAD_REPO_BRANCH || // AppVeyor
    null
  );
}

/**
 * Get the PR base ref (target branch) from CI environment variables
 * @returns {string|null} PR base ref or null if not available
 */
export function getPullRequestBaseRef() {
  return (
    process.env.VIZZLY_PR_BASE_REF || // Vizzly override
    process.env.GITHUB_BASE_REF || // GitHub Actions
    process.env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME || // GitLab CI
    process.env.TRAVIS_BRANCH || // Travis CI (target branch)
    process.env.BUILDKITE_PULL_REQUEST_BASE_BRANCH || // Buildkite
    process.env.DRONE_TARGET_BRANCH || // Drone CI
    process.env.ghprbTargetBranch || // Jenkins
    process.env.SYSTEM_PULLREQUEST_TARGETBRANCH?.replace(
      /^refs\/heads\//,
      ''
    ) || // Azure DevOps
    process.env.APPVEYOR_REPO_BRANCH || // AppVeyor (target branch)
    null
  );
}

/**
 * Check if we're currently in a pull request context
 * @returns {boolean} True if in a PR context
 */
export function isPullRequest() {
  return getPullRequestNumber() !== null;
}

/**
 * Get the CI provider name
 * @returns {string} CI provider name or 'unknown'
 */
export function getCIProvider() {
  if (process.env.GITHUB_ACTIONS) return 'github-actions';
  if (process.env.GITLAB_CI) return 'gitlab-ci';
  if (process.env.CIRCLECI) return 'circleci';
  if (process.env.TRAVIS) return 'travis-ci';
  if (process.env.BUILDKITE) return 'buildkite';
  if (process.env.DRONE) return 'drone-ci';
  if (process.env.JENKINS_URL) return 'jenkins';
  if (process.env.AZURE_HTTP_USER_AGENT || process.env.TF_BUILD)
    return 'azure-devops';
  if (process.env.CODEBUILD_BUILD_ID) return 'aws-codebuild';
  if (process.env.APPVEYOR) return 'appveyor';
  if (process.env.SEMAPHORE) return 'semaphore';
  if (process.env.WERCKER) return 'wercker';
  if (process.env.BITBUCKET_BUILD_NUMBER) return 'bitbucket-pipelines';
  if (process.env.HEROKU_TEST_RUN_ID) return 'heroku-ci';
  return 'unknown';
}
