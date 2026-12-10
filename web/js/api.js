// Server API.

async function call(method, path, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const r = await fetch(path, opts);
  let j = null;
  try { j = await r.json(); } catch { j = null; }
  if (!r.ok) throw new Error((j && j.error) || r.statusText);
  return j;
}

export const api = {
  config: () => call('GET', '/api/config'),
  scores: (difficulty) => call('GET', '/api/scores?difficulty=' + encodeURIComponent(difficulty)),
  startRun: (difficulty, level) => call('POST', '/api/run', { difficulty, level }),
  // Every finished game is posted, qualifying or not, so that hosts such
  // as the arcade launcher see the end of the round.
  submit: (entry) => call('POST', '/api/scores', entry),
};
