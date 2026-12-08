import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import {
  db,
  getGitHubRow,
  getGitHubStatusSanitized,
  listAuditEntries,
  listPendingPatches,
  listProjectFiles,
  recordAuditEntry,
} from './db.ts';
import {
  encryptSecretValue,
  isSensitiveFilePath,
  isValidGitHubRepo,
  redactSecrets,
  sanitizeSafeRepoPath,
} from './security.ts';

function getAppBaseUrl(req?: Request): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured) return configured.replace(/\/+$/, '');
  const host = req?.get('host');
  if (host) {
    const proto = req?.protocol === 'https' ? 'https' : 'http';
    return `${proto}://${host}`.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

function getRedirectUri(req?: Request): string {
  return `${getAppBaseUrl(req)}/auth/callback`;
}

function detectLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    kt: 'kotlin',
    kts: 'kotlin',
    java: 'java',
    xml: 'xml',
    gradle: 'groovy',
    json: 'json',
    md: 'markdown',
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    py: 'python',
    txt: 'text',
    pro: 'text',
    properties: 'properties',
    yml: 'yaml',
    yaml: 'yaml',
  };
  return map[ext] || 'text';
}

function explainGitHubBuildFailure(conclusion: string | null, failedSteps: string[]): string {
  if (conclusion === 'success') return 'Build succeeded on this branch.';
  if (conclusion === 'cancelled') return 'Workflow run was cancelled before finishing.';
  if (conclusion === 'timed_out') return 'Workflow run timed out on GitHub Actions.';
  if (failedSteps.length > 0) {
    return `Failed at step(s): ${failedSteps.join(', ')}. Inspect the workflow logs for compiler or dependency errors.`;
  }
  if (conclusion === 'failure') {
    return 'GitHub Actions build failed. Open the run logs to see Gradle or test errors.';
  }
  return conclusion ? `Run ended with status: ${conclusion}` : 'Workflow is still queued or running.';
}

const pendingOAuthStates = new Map<string, number>();

function issueOAuthState(): string {
  const now = Date.now();
  for (const [k, exp] of pendingOAuthStates.entries()) {
    if (exp < now) pendingOAuthStates.delete(k);
  }
  const state = crypto.randomBytes(20).toString('hex');
  pendingOAuthStates.set(state, now + 10 * 60_000);
  return state;
}

function consumeOAuthState(state: string): boolean {
  const exp = pendingOAuthStates.get(state);
  if (!exp) return false;
  pendingOAuthStates.delete(state);
  return exp >= Date.now();
}

export function registerGitHubRoutes(app: Express): void {
  // Status endpoint (never returns raw token)
  app.get('/api/github/status', (_req: Request, res: Response) => {
    res.json(getGitHubStatusSanitized());
  });

  app.get('/api/audit', (_req: Request, res: Response) => {
    res.json({ entries: listAuditEntries() });
  });

  // OAuth authorization URL with minimum required scopes (repo for selected repo read/write, read:user)
  app.get('/api/github/auth/url', (req: Request, res: Response) => {
    const clientId = process.env.GITHUB_CLIENT_ID;
    const redirectUri = getRedirectUri(req);
    if (!clientId || !process.env.GITHUB_CLIENT_SECRET) {
      res.json({
        configured: false,
        redirectUri,
        url: null,
        message:
          'GitHub OAuth Client ID and Secret are not configured on the server. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in environment secrets, or inspect public repos.',
      });
      return;
    }

    const state = issueOAuthState();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'repo read:user',
      state,
    });
    res.json({
      configured: true,
      redirectUri,
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    });
  });

  const handleCallback = async (req: Request, res: Response) => {
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;

    if (!code || !state || !consumeOAuthState(state) || !clientId || !clientSecret) {
      res.status(400).send(`
        <html><body style="background:#060911;color:#f87171;font-family:sans-serif;padding:24px;">
          <p>GitHub OAuth could not complete: invalid or expired state/code or missing server credentials.</p>
        </body></html>
      `);
      return;
    }

    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: getRedirectUri(req),
        }),
      });
      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
      }

      const userRes = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'JARVIS-AI-Team-Studio',
        },
      });
      const userJson = (await userRes.json()) as { login?: string; avatar_url?: string };

      db.prepare(`
        UPDATE github_connections
        SET username = ?, avatar_url = ?, token = ?, auth_method = 'oauth', updated_at = ?
        WHERE id = 'default'
      `).run(
        userJson.login || null,
        userJson.avatar_url || null,
        encryptSecretValue(tokenData.access_token),
        new Date().toISOString()
      );

      let targetOrigin = '*';
      try {
        targetOrigin = new URL(getAppBaseUrl(req)).origin;
      } catch {
        targetOrigin = '*';
      }

      res.send(`
        <html>
          <body style="background:#060911;color:#10F5A0;font-family:sans-serif;padding:24px;">
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', provider: 'github' }, ${JSON.stringify(targetOrigin)});
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
            <p>GitHub connected successfully. This window should close automatically.</p>
          </body>
        </html>
      `);
    } catch (err) {
      const msg = redactSecrets(err instanceof Error ? err.message : 'GitHub authorization failed');
      res.status(500).send(`
        <html><body style="background:#060911;color:#f87171;font-family:sans-serif;padding:24px;">
          <p>GitHub OAuth error: ${msg.replace(/</g, '&lt;')}</p>
        </body></html>
      `);
    }
  };

  app.get(['/auth/callback', '/auth/callback/'], handleCallback);

  app.post('/api/github/connect-pat', async (req: Request, res: Response) => {
    const token = String(req.body?.token || '').trim();
    const repo = String(req.body?.repo || 'ganpatpurimnagar-hub/Jarvis-pro').trim();
    const branch = String(req.body?.branch || 'grok/team-studio').trim();
    if (!isValidGitHubRepo(repo)) {
      res.status(400).json({ error: 'Repository must be in valid owner/repo format.' });
      return;
    }

    if (!token) {
      db.prepare(`
        UPDATE github_connections
        SET token = '', username = NULL, avatar_url = NULL, selected_repo = ?, selected_branch = ?, auth_method = 'public', updated_at = ?
        WHERE id = 'default'
      `).run(repo, branch, new Date().toISOString());
      res.json(getGitHubStatusSanitized());
      return;
    }

    try {
      const userRes = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'JARVIS-AI-Team-Studio',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!userRes.ok) {
        res.status(401).json({ error: 'Invalid or expired GitHub token. Please verify token scopes and try again.' });
        return;
      }
      const userJson = (await userRes.json()) as { login?: string; avatar_url?: string };
      db.prepare(`
        UPDATE github_connections
        SET username = ?, avatar_url = ?, token = ?, selected_repo = ?, selected_branch = ?, auth_method = 'pat', updated_at = ?
        WHERE id = 'default'
      `).run(
        userJson.login || null,
        userJson.avatar_url || null,
        encryptSecretValue(token),
        repo,
        branch,
        new Date().toISOString()
      );

      res.json(getGitHubStatusSanitized());
    } catch (err) {
      res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'Failed to verify GitHub token') });
    }
  });

  app.post('/api/github/disconnect', async (_req: Request, res: Response) => {
    const current = getGitHubRow();
    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;

    // Revoke GitHub OAuth token cleanly when OAuth credentials exist
    if (current.auth_method === 'oauth' && current.token && clientId && clientSecret) {
      try {
        const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
        await fetch(`https://api.github.com/applications/${clientId}/grant`, {
          method: 'DELETE',
          headers: {
            Authorization: `Basic ${auth}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'User-Agent': 'JARVIS-AI-Team-Studio',
          },
          body: JSON.stringify({ access_token: current.token }),
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        // Still clear local stored token even if upstream revocation fails
      }
    }

    db.prepare(`
      UPDATE github_connections
      SET username = NULL, avatar_url = NULL, token = '', auth_method = 'none', updated_at = ?
      WHERE id = 'default'
    `).run(new Date().toISOString());

    recordAuditEntry({
      actor: current.username || 'Studio User',
      provider: 'github',
      action: 'github_disconnect',
      target: current.selected_repo,
      status: 'approved',
      details: 'Disconnected GitHub access and cleared stored credentials.',
      commitSha: null,
    });

    res.json(getGitHubStatusSanitized());
  });

  app.put('/api/github/config', (req: Request, res: Response) => {
    const current = getGitHubRow();
    const selectedRepo = String(req.body?.selectedRepo || current.selected_repo).trim();
    if (!isValidGitHubRepo(selectedRepo)) {
      res.status(400).json({ error: 'Repository must be in valid owner/repo format.' });
      return;
    }
    const selectedBranch = String(req.body?.selectedBranch || current.selected_branch).trim();
    let workingBranch = String(req.body?.workingBranch || current.working_branch || 'grok/team-studio').trim();
    const explicitMainOverride = Boolean(req.body?.explicitMainOverride);
    if (!explicitMainOverride && (workingBranch === 'main' || workingBranch === 'master')) {
      workingBranch = 'grok/team-studio';
    }
    const projectDir = String(req.body?.projectDir ?? current.project_dir).trim();

    db.prepare(`
      UPDATE github_connections
      SET selected_repo = ?, selected_branch = ?, working_branch = ?, project_dir = ?, updated_at = ?
      WHERE id = 'default'
    `).run(selectedRepo, selectedBranch, workingBranch, projectDir, new Date().toISOString());

    res.json(getGitHubStatusSanitized());
  });

  app.get('/api/github/repos', async (_req: Request, res: Response) => {
    const gh = getGitHubRow();
    if (!gh.token) {
      res.json({
        repos: [
          {
            fullName: gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro',
            defaultBranch: gh.selected_branch || 'grok/team-studio',
            private: false,
          },
        ],
      });
      return;
    }

    try {
      const r = await fetch('https://api.github.com/user/repos?per_page=50&sort=updated', {
        headers: {
          Authorization: `Bearer ${gh.token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'JARVIS-AI-Team-Studio',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) {
        const text = await r.text();
        res.status(r.status).json({ error: `GitHub API error: ${redactSecrets(text.slice(0, 200))}` });
        return;
      }
      const data = (await r.json()) as Array<{ full_name: string; default_branch: string; private: boolean }>;
      res.json({
        repos: data.map((repo) => ({
          fullName: repo.full_name,
          defaultBranch: repo.default_branch,
          private: repo.private,
        })),
      });
    } catch (err) {
      res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'Failed to list repos') });
    }
  });

  app.get('/api/github/branches', async (req: Request, res: Response) => {
    const gh = getGitHubRow();
    const repo = String(req.query.repo || gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro').trim();
    if (!isValidGitHubRepo(repo)) {
      res.status(400).json({ error: 'Invalid GitHub repository format.' });
      return;
    }
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'JARVIS-AI-Team-Studio',
    };
    if (gh.token) headers.Authorization = `Bearer ${gh.token}`;

    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/branches`, {
        headers,
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) {
        const text = await r.text();
        res.status(r.status).json({ error: `Unable to fetch branches for ${repo}: ${redactSecrets(text.slice(0, 200))}` });
        return;
      }
      const data = (await r.json()) as Array<{ name: string; protected: boolean }>;
      res.json({ branches: data });
    } catch (err) {
      res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'Failed to list branches') });
    }
  });

  app.get('/api/github/tree', async (req: Request, res: Response) => {
    const gh = getGitHubRow();
    const repo = String(req.query.repo || gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro').trim();
    if (!isValidGitHubRepo(repo)) {
      res.status(400).json({ error: 'Invalid GitHub repository format.' });
      return;
    }
    const branch = String(req.query.branch || gh.selected_branch || 'grok/team-studio').trim();
    const rawDir = String(req.query.path ?? gh.project_dir ?? 'team-studio/').trim();
    const dir = rawDir === '' || rawDir === '/' ? '' : sanitizeSafeRepoPath(rawDir) ?? '';
    if (rawDir !== '' && rawDir !== '/' && !dir) {
      res.status(400).json({ error: 'Invalid directory path.' });
      return;
    }
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'JARVIS-AI-Team-Studio',
    };
    if (gh.token) headers.Authorization = `Bearer ${gh.token}`;

    try {
      const r = await fetch(
        `https://api.github.com/repos/${repo}/contents/${dir}?ref=${encodeURIComponent(branch)}`,
        { headers, signal: AbortSignal.timeout(12000) }
      );
      if (!r.ok) {
        const errBody = await r.text();
        res.status(r.status).json({ error: `GitHub API (${r.status}): ${redactSecrets(errBody.slice(0, 250))}` });
        return;
      }
      const data = await r.json();
      res.json({ repo, branch, path: dir, entries: Array.isArray(data) ? data : [data] });
    } catch (err) {
      res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'GitHub browse error') });
    }
  });

  app.post('/api/github/import', async (req: Request, res: Response) => {
    const gh = getGitHubRow();
    const repo = String(req.body?.repo || gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro').trim();
    if (!isValidGitHubRepo(repo)) {
      res.status(400).json({ error: 'Invalid GitHub repository format.' });
      return;
    }
    const branch = String(req.body?.branch || gh.selected_branch || 'grok/team-studio').trim();
    const rawBaseDir = String(req.body?.dir ?? gh.project_dir ?? 'team-studio/').trim();
    const baseDir = rawBaseDir === '' || rawBaseDir === '/' ? '' : sanitizeSafeRepoPath(rawBaseDir) ?? '';
    if (rawBaseDir !== '' && rawBaseDir !== '/' && !baseDir) {
      res.status(400).json({ error: 'Invalid base directory path.' });
      return;
    }
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'JARVIS-AI-Team-Studio',
    };
    if (gh.token) headers.Authorization = `Bearer ${gh.token}`;

    try {
      const treeRes = await fetch(
        `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
        { headers, signal: AbortSignal.timeout(15000) }
      );
      if (!treeRes.ok) {
        const text = await treeRes.text();
        res.status(treeRes.status).json({
          error: `Failed to fetch repo tree (${treeRes.status}): ${redactSecrets(text.slice(0, 220))}`,
        });
        return;
      }
      const treeData = (await treeRes.json()) as {
        tree?: Array<{ path: string; type: string; size?: number; sha: string }>;
      };

      const allowedExts = /\.(kt|kts|java|xml|gradle|json|md|txt|pro|properties|ts|tsx|js|py|yaml|yml)$/i;
      const candidates = (treeData.tree || [])
        .filter((item) => item.type === 'blob')
        .filter((item) => !isSensitiveFilePath(item.path))
        .filter((item) => !baseDir || item.path.startsWith(baseDir))
        .filter((item) => allowedExts.test(item.path) && (item.size || 0) <= 250_000)
        .slice(0, 60);

      let importedCount = 0;
      const now = new Date().toISOString();

      for (const item of candidates) {
        const encodedPath = item.path.split('/').map(encodeURIComponent).join('/');
        const fileRes = await fetch(
          `https://api.github.com/repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
          { headers, signal: AbortSignal.timeout(10000) }
        );
        if (!fileRes.ok) continue;
        const fileJson = (await fileRes.json()) as { content?: string; encoding?: string; sha?: string; size?: number };
        if (fileJson.encoding !== 'base64' || !fileJson.content) continue;
        const decoded = Buffer.from(fileJson.content, 'base64').toString('utf8');
        const name = item.path.split('/').pop() || item.path;

        db.prepare(`
          INSERT INTO project_files (id, path, name, content, language, size, source, github_sha, branch, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 'github', ?, ?, ?)
          ON CONFLICT(path) DO UPDATE SET
            content = excluded.content,
            language = excluded.language,
            size = excluded.size,
            source = 'github',
            github_sha = excluded.github_sha,
            branch = excluded.branch,
            updated_at = excluded.updated_at
        `).run(
          crypto.randomUUID(),
          item.path,
          name,
          decoded,
          detectLanguage(item.path),
          Buffer.byteLength(decoded, 'utf8'),
          fileJson.sha || item.sha,
          branch,
          now
        );
        importedCount++;
      }

      res.json({ importedCount, scannedCount: candidates.length, repo, branch });
    } catch (err) {
      res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'GitHub import failed') });
    }
  });

  app.post('/api/github/import-file', async (req: Request, res: Response) => {
    const gh = getGitHubRow();
    const repo = String(req.body?.repo || gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro').trim();
    if (!isValidGitHubRepo(repo)) {
      res.status(400).json({ error: 'Invalid GitHub repository format.' });
      return;
    }
    const branch = String(req.body?.branch || gh.selected_branch || 'grok/team-studio').trim();
    const filePath = sanitizeSafeRepoPath(String(req.body?.path || ''));
    if (!filePath) {
      res.status(400).json({ error: 'A valid repository file path is required.' });
      return;
    }
    if (isSensitiveFilePath(filePath)) {
      res.status(403).json({ error: 'Importing sensitive credential or keystore files is blocked.' });
      return;
    }

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'JARVIS-AI-Team-Studio',
    };
    if (gh.token) headers.Authorization = `Bearer ${gh.token}`;

    try {
      const encodedFilePath = filePath.split('/').map(encodeURIComponent).join('/');
      const fileRes = await fetch(
        `https://api.github.com/repos/${repo}/contents/${encodedFilePath}?ref=${encodeURIComponent(branch)}`,
        { headers, signal: AbortSignal.timeout(12000) }
      );
      if (!fileRes.ok) {
        const errText = await fileRes.text();
        res.status(fileRes.status).json({
          error: `GitHub API (${fileRes.status}): ${redactSecrets(errText.slice(0, 220))}`,
        });
        return;
      }
      const fileJson = (await fileRes.json()) as {
        path?: string;
        content?: string;
        encoding?: string;
        sha?: string;
      };
      if (fileJson.encoding !== 'base64' || !fileJson.content) {
        res.status(400).json({ error: 'Target is not a readable text file on GitHub.' });
        return;
      }
      const decoded = Buffer.from(fileJson.content, 'base64').toString('utf8');
      const targetPath = fileJson.path || filePath;
      const name = targetPath.split('/').pop() || targetPath;
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO project_files (id, path, name, content, language, size, source, github_sha, branch, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'github', ?, ?, ?)
        ON CONFLICT(path) DO UPDATE SET
          content = excluded.content,
          language = excluded.language,
          size = excluded.size,
          source = 'github',
          github_sha = excluded.github_sha,
          branch = excluded.branch,
          updated_at = excluded.updated_at
      `).run(
        crypto.randomUUID(),
        targetPath,
        name,
        decoded,
        detectLanguage(targetPath),
        Buffer.byteLength(decoded, 'utf8'),
        fileJson.sha || null,
        branch,
        now
      );

      const files = listProjectFiles();
      const importedFile = files.find((f) => f.path === targetPath) || null;
      res.json({ file: importedFile, files, patches: listPendingPatches() });
    } catch (err) {
      res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'Failed to import GitHub file') });
    }
  });

  // Push approved patches to working branch (never main unless explicitly approved by user!)
  app.post('/api/github/prepare-commit', async (req: Request, res: Response) => {
    const gh = getGitHubRow();
    if (!gh.token) {
      res.status(401).json({
        error: 'GitHub write authorization is required. Connect via GitHub OAuth or Personal Access Token with repo access first.',
      });
      return;
    }

    const repo = gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro';
    if (!isValidGitHubRepo(repo)) {
      res.status(400).json({ error: 'Invalid GitHub repository format.' });
      return;
    }
    const baseBranch = gh.selected_branch || 'grok/team-studio';
    const explicitApproveMain = Boolean(req.body?.explicitApproveMain);
    let workingBranch = String(req.body?.workingBranch || gh.working_branch || 'grok/team-studio').trim();
    if (!explicitApproveMain && (workingBranch === 'main' || workingBranch === 'master')) {
      res.status(403).json({
        error: 'Branch protection active: direct commits to main/master are blocked unless explicitly approved.',
      });
      return;
    }
    const commitMessage = String(req.body?.commitMessage || 'JARVIS AI Team Studio: Apply approved changes').trim();
    const createPr = Boolean(req.body?.createPr);

    const approvedPatches = listPendingPatches().filter((p) => p.status === 'approved' && !p.commitSha);
    if (approvedPatches.length === 0) {
      res.status(400).json({
        error: 'No newly approved patches waiting to commit. Approve at least one pending diff first.',
      });
      return;
    }

    const headers = {
      Authorization: `Bearer ${gh.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'JARVIS-AI-Team-Studio',
    };

    try {
      // Check if working branch exists; if not, branch from baseBranch (falling back to default repo branch)
      let branchCheck = await fetch(
        `https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(workingBranch)}`,
        { headers, signal: AbortSignal.timeout(12000) }
      );
      if (branchCheck.status === 404) {
        const refRes = await fetch(
          `https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
          { headers }
        );
        if (!refRes.ok) {
          throw new Error(`Unable to read base branch "${baseBranch}" (${refRes.status}).`);
        }
        const refData = (await refRes.json()) as { object: { sha: string } };
        const createRefRes = await fetch(`https://api.github.com/repos/${repo}/git/refs`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ref: `refs/heads/${workingBranch}`,
            sha: refData.object.sha,
          }),
        });
        if (!createRefRes.ok) {
          const err = await createRefRes.text();
          throw new Error(`Failed to create working branch "${workingBranch}": ${err.slice(0, 200)}`);
        }
      } else if (!branchCheck.ok) {
        const err = await branchCheck.text();
        throw new Error(`GitHub branch check failed (${branchCheck.status}): ${err.slice(0, 200)}`);
      }

      const committedFiles: Array<{ path: string; sha: string }> = [];
      for (const patch of approvedPatches) {
        if (isSensitiveFilePath(patch.filePath)) continue;

        const encodedPatchPath = patch.filePath.split('/').map(encodeURIComponent).join('/');
        const existingRes = await fetch(
          `https://api.github.com/repos/${repo}/contents/${encodedPatchPath}?ref=${encodeURIComponent(workingBranch)}`,
          { headers }
        );
        let fileSha: string | undefined;
        if (existingRes.ok) {
          const existingData = (await existingRes.json()) as { sha?: string };
          fileSha = existingData.sha;
        }

        const putRes = await fetch(`https://api.github.com/repos/${repo}/contents/${encodedPatchPath}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            message: `${commitMessage} (${patch.filePath})`,
            content: Buffer.from(patch.proposedContent, 'utf8').toString('base64'),
            branch: workingBranch,
            ...(fileSha ? { sha: fileSha } : {}),
          }),
        });
        if (!putRes.ok) {
          const err = await putRes.text();
          throw new Error(`Failed to commit ${patch.filePath}: ${err.slice(0, 200)}`);
        }
        const putJson = (await putRes.json()) as { commit?: { sha?: string } };
        const confirmedCommitSha = putJson.commit?.sha || '';
        committedFiles.push({ path: patch.filePath, sha: confirmedCommitSha });

        db.prepare('UPDATE pending_patches SET commit_sha = ? WHERE id = ?').run(
          confirmedCommitSha,
          patch.id
        );

        recordAuditEntry({
          actor: patch.assistantName || 'Studio User',
          provider: patch.providerUsed || 'github',
          action: 'github_commit',
          target: `${repo}@${workingBranch}:${patch.filePath}`,
          status: 'committed',
          details: `${commitMessage} — ${patch.summary}`,
          commitSha: confirmedCommitSha || null,
        });
      }

      let prUrl: string | null = null;
      if (createPr && workingBranch !== 'main' && workingBranch !== baseBranch) {
        const prRes = await fetch(`https://api.github.com/repos/${repo}/pulls`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: commitMessage,
            head: workingBranch,
            base: baseBranch,
            body: `Prepared by JARVIS AI Team Studio.\n\nModified files:\n${committedFiles
              .map((f) => `- \`${f.path}\` (${f.sha.slice(0, 7)})`)
              .join('\n')}`,
          }),
        });
        if (prRes.ok) {
          const prJson = (await prRes.json()) as { html_url?: string };
          prUrl = prJson.html_url || null;
        }
      }

      res.json({
        ok: true,
        repo,
        baseBranch,
        workingBranch,
        committedFiles: committedFiles.map((c) => c.path),
        commitShas: committedFiles,
        prUrl,
      });
    } catch (err) {
      const msg = redactSecrets(err instanceof Error ? err.message : 'GitHub commit failed');
      recordAuditEntry({
        actor: 'Studio User',
        provider: 'github',
        action: 'github_commit',
        target: `${repo}@${workingBranch}`,
        status: 'failed',
        details: msg,
        commitSha: null,
      });
      res.status(500).json({ error: msg });
    }
  });

  // Detect build system, workflows, real GitHub Actions runs & verified APK artifacts on selected branch
  app.get('/api/github/builds', async (req: Request, res: Response) => {
    const gh = getGitHubRow();
    const repo = String(req.query.repo || gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro').trim();
    if (!isValidGitHubRepo(repo)) {
      res.status(400).json({ error: 'Invalid GitHub repository format.' });
      return;
    }
    const branch = String(req.query.branch || gh.working_branch || gh.selected_branch || 'grok/team-studio').trim();

    const localFiles = listProjectFiles();
    const detectedBuildSystem: string[] = [];
    if (localFiles.some((f) => f.name === 'build.gradle' || f.name === 'build.gradle.kts')) {
      detectedBuildSystem.push('Gradle (Android / Kotlin)');
    }
    if (localFiles.some((f) => f.name === 'gradlew')) {
      detectedBuildSystem.push('Gradle Wrapper');
    }
    if (localFiles.some((f) => f.name === 'AndroidManifest.xml')) {
      detectedBuildSystem.push('Android SDK');
    }
    if (localFiles.some((f) => f.name === 'package.json')) {
      detectedBuildSystem.push('Node.js / npm');
    }

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'JARVIS-AI-Team-Studio',
    };
    if (gh.token) headers.Authorization = `Bearer ${gh.token}`;

    try {
      const wfRes = await fetch(`https://api.github.com/repos/${repo}/actions/workflows`, {
        headers,
        signal: AbortSignal.timeout(12000),
      });
      if (!wfRes.ok) {
        const errBody = await wfRes.text();
        res.json({
          repo,
          branch,
          detectedBuildSystem,
          workflows: [],
          runs: [],
          error:
            wfRes.status === 404 || wfRes.status === 401
              ? `Cannot inspect GitHub Actions for ${repo} (HTTP ${wfRes.status}). Connect an authorized GitHub account with repo/actions permissions.`
              : `GitHub Actions API returned ${wfRes.status}: ${redactSecrets(errBody.slice(0, 180))}`,
        });
        return;
      }

      const wfData = (await wfRes.json()) as {
        workflows?: Array<{ id: number; name: string; path: string; state: string }>;
      };

      const runsRes = await fetch(
        `https://api.github.com/repos/${repo}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=8`,
        { headers, signal: AbortSignal.timeout(12000) }
      );
      const runsJson = runsRes.ok
        ? ((await runsRes.json()) as {
            workflow_runs?: Array<{
              id: number;
              name: string;
              status: string;
              conclusion: string | null;
              head_branch: string;
              head_sha: string;
              html_url: string;
              created_at: string;
            }>;
          })
        : { workflow_runs: [] };

      const detailedRuns = [];
      for (const run of (runsJson.workflow_runs || []).slice(0, 5)) {
        // Only inspect runs that actually belong to the requested branch
        if (run.head_branch !== branch) continue;

        let failedSteps: string[] = [];
        if (run.conclusion === 'failure') {
          const jobsRes = await fetch(`https://api.github.com/repos/${repo}/actions/runs/${run.id}/jobs`, {
            headers,
          });
          if (jobsRes.ok) {
            const jobsJson = (await jobsRes.json()) as {
              jobs?: Array<{ steps?: Array<{ name: string; conclusion: string | null }> }>;
            };
            failedSteps = (jobsJson.jobs || [])
              .flatMap((j) => j.steps || [])
              .filter((s) => s.conclusion === 'failure')
              .map((s) => s.name);
          }
        }

        let artifacts: Array<{
          id: number;
          name: string;
          sizeInBytes: number;
          expired: boolean;
          downloadUrl: string;
        }> = [];
        // Strictly return artifacts only if this exact branch build succeeded
        if (run.conclusion === 'success') {
          const artRes = await fetch(
            `https://api.github.com/repos/${repo}/actions/runs/${run.id}/artifacts`,
            { headers }
          );
          if (artRes.ok) {
            const artJson = (await artRes.json()) as {
              artifacts?: Array<{
                id: number;
                name: string;
                size_in_bytes: number;
                expired: boolean;
                archive_download_url: string;
              }>;
            };
            artifacts = (artJson.artifacts || [])
              .filter((a) => !a.expired)
              .map((a) => ({
                id: a.id,
                name: a.name,
                sizeInBytes: a.size_in_bytes,
                expired: a.expired,
                downloadUrl: `https://github.com/${repo}/actions/runs/${run.id}/artifacts/${a.id}`,
              }));
          }
        }

        detailedRuns.push({
          id: run.id,
          name: run.name,
          status: run.status,
          conclusion: run.conclusion,
          headBranch: run.head_branch,
          headSha: run.head_sha,
          htmlUrl: run.html_url,
          createdAt: run.created_at,
          plainSummary: explainGitHubBuildFailure(run.conclusion, failedSteps),
          artifacts,
        });
      }

      res.json({
        repo,
        branch,
        detectedBuildSystem,
        workflows: wfData.workflows || [],
        runs: detailedRuns,
      });
    } catch (err) {
      res.json({
        repo,
        branch,
        detectedBuildSystem,
        workflows: [],
        runs: [],
        error: redactSecrets(err instanceof Error ? err.message : 'Unable to check GitHub Actions'),
      });
    }
  });

  // Trigger a user-approved workflow dispatch on the working branch
  app.post('/api/github/builds/dispatch', async (req: Request, res: Response) => {
    const gh = getGitHubRow();
    if (!gh.token) {
      res.status(401).json({ error: 'GitHub authorization with Actions write permission is required.' });
      return;
    }
    if (!req.body?.userApproved) {
      res.status(400).json({ error: 'Explicit user approval is required before triggering a build workflow.' });
      return;
    }

    const repo = String(req.body?.repo || gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro').trim();
    if (!isValidGitHubRepo(repo)) {
      res.status(400).json({ error: 'Invalid GitHub repository format.' });
      return;
    }
    const branch = String(req.body?.branch || gh.working_branch || 'grok/team-studio').trim();
    const workflowId = String(req.body?.workflowId || '').trim();
    if (!workflowId) {
      res.status(400).json({ error: 'workflowId is required.' });
      return;
    }
    if (branch === 'main' || branch === 'master') {
      res.status(403).json({ error: 'Workflow dispatch on main/master is blocked by branch protection.' });
      return;
    }

    try {
      const dispatchRes = await fetch(
        `https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflowId)}/dispatches`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${gh.token}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'User-Agent': 'JARVIS-AI-Team-Studio',
          },
          body: JSON.stringify({ ref: branch }),
        }
      );

      if (!dispatchRes.ok) {
        const errText = await dispatchRes.text();
        throw new Error(`GitHub returned ${dispatchRes.status}: ${redactSecrets(errText.slice(0, 200))}`);
      }

      recordAuditEntry({
        actor: 'Studio User',
        provider: 'github_actions',
        action: 'dispatch_build',
        target: `${repo}@${branch} (workflow ${workflowId})`,
        status: 'approved',
        details: 'User approved and triggered GitHub Actions workflow.',
        commitSha: null,
      });

      res.json({ ok: true, repo, branch, workflowId });
    } catch (err) {
      res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'Failed to dispatch build') });
    }
  });
}
