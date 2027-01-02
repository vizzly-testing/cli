export function checkReleaseRun(workflow, run, sha) {
  if (
    run?.head_sha !== sha ||
    run.head_branch !== 'main' ||
    run.event !== 'push' ||
    run.status !== 'completed' ||
    run.conclusion !== 'success'
  ) {
    throw new Error(
      `Wait for ${workflow} to pass on main at ${sha} before releasing. ${run?.html_url ?? ''}`
    );
  }
}

export function readReleaseNotes(markdown, project) {
  let [, entry] = markdown.split(/^## (?=\[)/m, 2);
  let [heading, ...lines] = (entry ?? '').split('\n');
  let version = /^\[(\d+\.\d+\.\d+(?:-beta\.\d+)?)\] - \d{4}-\d{2}-\d{2}$/.exec(
    heading.trim()
  )?.[1];
  if (!version)
    throw new Error('Start the changelog with ## [version] - YYYY-MM-DD.');
  let notes = lines.join('\n').trim();
  let tag = project === 'cli' ? `v${version}` : `${project}/v${version}`;
  let compare = 'https://github.com/vizzly-testing/cli/compare/';
  let links = notes.matchAll(/\]\((https:\/\/[^\s)]+)\)/g);
  if (
    !Array.from(links, match => match[1]).some(
      url => url.startsWith(compare) && url.endsWith(`...${tag}`)
    )
  ) {
    throw new Error(
      `Add a full changelog link comparing the previous tag to ${tag}.`
    );
  }
  let prose = notes
    .split('\n')
    .filter(line => !line.startsWith('#') && !line.includes(compare))
    .join('\n')
    .trim();
  if (
    !prose ||
    /See the full diff for detailed changes|^Release v\d|^TBD$|^TODO\b/im.test(
      prose
    )
  ) {
    throw new Error(
      'Write release notes that explain what changed before publishing.'
    );
  }
  return { version, notes: project === 'ruby' ? `## ${entry.trim()}` : notes };
}
