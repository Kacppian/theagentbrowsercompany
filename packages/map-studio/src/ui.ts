export const UI_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AgentBrowser Map Studio</title>
  <style>
    :root {
      --bg: #f4f1ea;
      --panel: #fffdf8;
      --ink: #1e293b;
      --muted: #5b6470;
      --line: #d8d3c8;
      --accent: #146c94;
      --accent-2: #0f5f81;
      --ok: #1f7a4d;
      --bad: #b54747;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Avenir Next", "Segoe UI", sans-serif;
      background: radial-gradient(circle at top right, #e2efe9 0%, var(--bg) 55%);
      color: var(--ink);
      min-height: 100vh;
    }
    .wrap {
      max-width: 1100px;
      margin: 0 auto;
      padding: 24px;
    }
    h1 {
      margin: 0 0 16px;
      font-size: 28px;
      letter-spacing: 0.2px;
    }
    .subtitle { color: var(--muted); margin-bottom: 20px; }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
    }
    @media (max-width: 900px) {
      .grid { grid-template-columns: 1fr; }
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 16px;
      box-shadow: 0 8px 28px rgba(14, 25, 34, 0.07);
    }
    label { display: block; font-weight: 600; margin-top: 10px; margin-bottom: 6px; }
    input, textarea, button {
      width: 100%;
      font: inherit;
      border-radius: 10px;
    }
    input, textarea {
      border: 1px solid var(--line);
      padding: 10px 12px;
      background: #fff;
    }
    textarea { min-height: 80px; resize: vertical; }
    button {
      margin-top: 12px;
      border: none;
      background: linear-gradient(160deg, var(--accent), var(--accent-2));
      color: #fff;
      padding: 10px 12px;
      cursor: pointer;
      font-weight: 600;
    }
    button.secondary {
      background: #edf4f7;
      color: #124861;
      border: 1px solid #c8dce7;
    }
    .status {
      display: inline-block;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      font-weight: 700;
    }
    .queued, .running { background: #fff4d7; color: #8a6110; }
    .completed { background: #dff7ea; color: var(--ok); }
    .failed { background: #ffe4e4; color: var(--bad); }
    pre {
      background: #111827;
      color: #f8fafc;
      border-radius: 10px;
      padding: 12px;
      overflow: auto;
      max-height: 420px;
      font-size: 12px;
    }
    .job-item {
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 10px;
      margin: 8px 0;
      cursor: pointer;
      background: #fff;
    }
    .job-item:hover { border-color: #b3c0ca; }
    .row { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
    .small { color: var(--muted); font-size: 12px; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Map Studio</h1>
    <div class="subtitle">Create and manage crawl jobs, then generate usable intent maps from any URL.</div>
    <div class="grid">
      <section class="card">
        <h3>New Crawl</h3>
        <label for="url">URL</label>
        <input id="url" placeholder="https://example.com" />
        <label for="objectives">Objectives (optional)</label>
        <textarea id="objectives" placeholder="e.g. search docs, compare pricing, extract product details"></textarea>
        <label for="maxPages">Max pages</label>
        <input id="maxPages" type="number" min="1" max="8" value="4" />
        <button id="startBtn">Start Crawl + Generate Map</button>
      </section>

      <section class="card">
        <div class="row"><h3 style="margin:0">Crawl Jobs</h3><button class="secondary" id="refreshBtn" style="width:auto; margin-top:0; padding:6px 10px;">Refresh</button></div>
        <div id="jobs"></div>
      </section>
    </div>

    <section class="card" style="margin-top:16px;">
      <div class="row">
        <h3 style="margin:0">Job Detail</h3>
        <div>
          <button class="secondary" id="saveBtn" style="width:auto; margin-top:0; padding:6px 10px;" disabled>Save Map to /maps</button>
        </div>
      </div>
      <div id="detail"></div>
      <pre id="json"></pre>
    </section>
  </div>

  <script>
    let selectedJobId = null;

    async function api(path, init) {
      const r = await fetch(path, { headers: { "content-type": "application/json" }, ...init });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    }

    async function loadJobs() {
      const jobs = await api('/api/crawls');
      const container = document.getElementById('jobs');
      container.innerHTML = '';
      for (const job of jobs) {
        const el = document.createElement('div');
        el.className = 'job-item';
        el.innerHTML = '<div class="row"><strong>' + job.input.url + '</strong><span class="status ' + job.status + '">' + job.status + '</span></div>' +
          '<div class="small">' + new Date(job.createdAt).toLocaleString() + '</div>';
        el.onclick = () => selectJob(job.id);
        container.appendChild(el);
      }
      if (selectedJobId) {
        const exists = jobs.find((j) => j.id === selectedJobId);
        if (!exists) selectedJobId = null;
      }
    }

    async function selectJob(id) {
      selectedJobId = id;
      const job = await api('/api/crawls/' + id);
      const detail = document.getElementById('detail');
      detail.innerHTML = '<p><strong>Job:</strong> ' + job.id + '</p>' +
        '<p><strong>Status:</strong> <span class="status ' + job.status + '">' + job.status + '</span></p>' +
        '<p><strong>Pages crawled:</strong> ' + (job.crawl?.pages?.length || 0) + '</p>' +
        (job.error ? '<p style="color:#b54747"><strong>Error:</strong> ' + job.error + '</p>' : '');

      document.getElementById('json').textContent = JSON.stringify(job.generatedMap || job.crawl || job, null, 2);
      const saveBtn = document.getElementById('saveBtn');
      saveBtn.disabled = !(job.status === 'completed' && job.generatedMap);
    }

    async function startJob() {
      const url = document.getElementById('url').value.trim();
      const objectives = document.getElementById('objectives').value.trim();
      const maxPages = parseInt(document.getElementById('maxPages').value, 10) || 4;
      if (!url) return alert('Please enter a URL');
      const job = await api('/api/crawls', { method: 'POST', body: JSON.stringify({ url, objectives, maxPages }) });
      selectedJobId = job.id;
      await loadJobs();
      await selectJob(job.id);
    }

    async function saveMap() {
      if (!selectedJobId) return;
      const res = await api('/api/crawls/' + selectedJobId + '/save-map', { method: 'POST' });
      alert('Saved map to ' + res.path);
    }

    document.getElementById('startBtn').onclick = startJob;
    document.getElementById('refreshBtn').onclick = loadJobs;
    document.getElementById('saveBtn').onclick = saveMap;

    loadJobs();
    setInterval(async () => {
      await loadJobs();
      if (selectedJobId) {
        try { await selectJob(selectedJobId); } catch {}
      }
    }, 2500);
  </script>
</body>
</html>`;
