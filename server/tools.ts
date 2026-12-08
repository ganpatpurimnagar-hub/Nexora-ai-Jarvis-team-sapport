import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import {
  db,
  getAssistantById,
  getGitHubRow,
  listProjectFiles,
  recordAuditEntry,
} from './db.ts';
import { isSensitiveFilePath, isValidGitHubRepo, redactSecrets, runStaticSafetyScan, sanitizeSafeRepoPath } from './security.ts';
import type {
  AndroidAuditFinding,
  AndroidAuditReport,
  ToolInvocationRecord,
  ToolPermission,
} from '../src/types/studio.ts';

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 127) return true;
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 0) return true;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm.startsWith('fe80:') || norm.startsWith('fc') || norm.startsWith('fd')) {
      return true;
    }
  }
  return false;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are permitted.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Access to local or internal hostnames is blocked.');
  }
  if (net.isIP(hostname) && isPrivateOrBlockedIp(hostname)) {
    throw new Error('Access to private or loopback IP addresses is blocked.');
  }
  try {
    const lookups = await dns.lookup(hostname, { all: true });
    for (const entry of lookups) {
      if (isPrivateOrBlockedIp(entry.address)) {
        throw new Error('Resolved address points to a private or blocked network.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('blocked')) throw err;
    throw new Error(`Unable to resolve hostname: ${hostname}`);
  }
  return parsed;
}

export interface ToolExecutionContext {
  assistantId: string;
  assistantName: string;
  permissions: ToolPermission[];
  taskId?: string | null;
}

export interface StudioToolDefinition {
  name: string;
  requiredPermissions: ToolPermission[];
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
}

export const STUDIO_TOOLS: StudioToolDefinition[] = [
  {
    name: 'inspect_workspace_tree',
    requiredPermissions: ['project_search', 'file_reading', 'github_integration'],
    description:
      'Get a complete overview tree of all stored Project Files and/or the live GitHub repository tree (paths, languages, sizes).',
    parameters: {
      type: 'object',
      properties: {
        include_github: { type: 'boolean', description: 'Set true to also fetch live GitHub recursive tree.' },
        branch: { type: 'string', description: 'Optional GitHub branch name.' },
      },
      required: [],
    },
  },
  {
    name: 'search_project_files',
    requiredPermissions: ['project_search', 'file_reading'],
    description:
      'Search across saved project files with exact line numbers by keyword or regex pattern.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword, symbol name, error message, or pattern to find.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_project_file',
    requiredPermissions: ['file_reading', 'code_review', 'android_project_analysis'],
    description:
      'Read numbered lines of a saved project file by path (supports optional start_line and end_line).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Exact or partial path of the project file to read.' },
        start_line: { type: 'integer', description: 'Optional 1-indexed start line.' },
        end_line: { type: 'integer', description: 'Optional 1-indexed end line.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'run_code_diagnostics',
    requiredPermissions: ['code_review', 'android_project_analysis', 'file_reading'],
    description:
      'Run Ultra Pro Max static code diagnostics across project files: checks syntax/brace balance, null-safety crash risks, Android manifest/lifecycle bugs, security leaks, and anti-patterns.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Optional specific file path to scan (scans all stored files if omitted).' },
      },
      required: [],
    },
  },
  {
    name: 'propose_file_change',
    requiredPermissions: ['file_creation', 'code_generation'],
    description:
      'Create a proposed file edit or new file patch for user review and approval. Never overwrites existing files without approval.',
    parameters: {
      type: 'object',
      properties: {
        file_path: { type: 'string', description: 'Target file path inside team-studio/.' },
        proposed_content: { type: 'string', description: 'Complete proposed file content.' },
        summary: { type: 'string', description: 'Clear summary of what this change fixes or implements.' },
      },
      required: ['file_path', 'proposed_content', 'summary'],
    },
  },
  {
    name: 'analyze_android_project',
    requiredPermissions: ['android_project_analysis', 'code_review'],
    description:
      'Inspect all imported Android project files (AndroidManifest.xml, build.gradle, Kotlin/Java sources) to summarize packages, dependencies, components, and potential crash risks.',
    parameters: {
      type: 'object',
      properties: {
        focus: { type: 'string', description: 'Optional focus area such as crashes, chat, permissions, or gradle.' },
      },
      required: [],
    },
  },
  {
    name: 'github_inspect_repo',
    requiredPermissions: ['github_integration'],
    description:
      'List files or read a file directly from the configured GitHub repository (read-only inspection).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory or file path inside the GitHub repo (defaults to team-studio/).' },
        branch: { type: 'string', description: 'Optional branch name (defaults to selected repository branch).' },
      },
      required: [],
    },
  },
  {
    name: 'read_website',
    requiredPermissions: ['website_reading', 'internet_research'],
    description: 'Fetch and read readable text from a public http/https webpage URL.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Public https:// or http:// URL to read.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'wikipedia_search',
    requiredPermissions: ['wikipedia_search', 'internet_research'],
    description:
      'Search Wikipedia (English or Hindi) and retrieve verified article summaries and canonical Wikipedia links.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Topic, person, technology, or concept to look up on Wikipedia.' },
        language: { type: 'string', description: 'Optional Wikipedia language code: "en" (default) or "hi" for Hindi.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'web_search',
    requiredPermissions: ['web_search', 'internet_research'],
    description:
      'Perform a live public web search to find up-to-date facts, documentation, answers, and clickable source URLs.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query to look up on the web.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'check_github_builds',
    requiredPermissions: ['github_integration'],
    description:
      'Check real GitHub Actions workflow runs and verified APK artifact availability on the active JARVIS repository branch.',
    parameters: {
      type: 'object',
      properties: {
        branch: { type: 'string', description: 'Optional branch name (defaults to active working branch).' },
      },
      required: [],
    },
  },
];

export function getAuthorizedTools(permissions: ToolPermission[]): StudioToolDefinition[] {
  const permSet = new Set(permissions);
  return STUDIO_TOOLS.filter((tool) => tool.requiredPermissions.some((req) => permSet.has(req)));
}

export interface DiagnosticFinding {
  file: string;
  line: number;
  severity: 'high' | 'medium' | 'low';
  issue: string;
}

export function runProjectDiagnosticsScan(targetPath?: string): {
  scannedFiles: number;
  findings: DiagnosticFinding[];
  note?: string;
} {
  const target = (targetPath || '').trim();
  const files = listProjectFiles().filter(
    (f) => !isSensitiveFilePath(f.path) && (!target || f.path.includes(target))
  );
  if (files.length === 0) {
    return {
      scannedFiles: 0,
      findings: [],
      note: 'No project files stored yet to scan. Sync from GitHub or upload code files first.',
    };
  }

  const findings: DiagnosticFinding[] = [];
  for (const f of files.slice(0, 40)) {
    const sec = runStaticSafetyScan(f.path, f.content);
    for (const msg of sec.findings) {
      findings.push({ file: f.path, line: 1, severity: 'high', issue: msg });
    }

    if (/\.(kt|kts|java|ts|tsx|js|jsx|json)$/i.test(f.path)) {
      let curlies = 0;
      let parens = 0;
      for (const ch of f.content) {
        if (ch === '{') curlies++;
        else if (ch === '}') curlies--;
        else if (ch === '(') parens++;
        else if (ch === ')') parens--;
      }
      if (curlies !== 0 || parens !== 0) {
        findings.push({
          file: f.path,
          line: f.content.split('\n').length,
          severity: 'high',
          issue: `Unbalanced delimiters detected (curly delta: ${curlies}, paren delta: ${parens}).`,
        });
      }
    }

    const lines = f.content.split('\n');
    lines.forEach((rawLine, idx) => {
      const lineNum = idx + 1;
      if (rawLine.includes('!!') && /\.(kt|kts)$/i.test(f.path)) {
        findings.push({
          file: f.path,
          line: lineNum,
          severity: 'medium',
          issue: 'Kotlin non-null assertion (!!) can cause NullPointerException crash.',
        });
      }
      if (/GlobalScope\.launch/i.test(rawLine)) {
        findings.push({
          file: f.path,
          line: lineNum,
          severity: 'medium',
          issue: 'GlobalScope.launch leaks lifecycle coroutines; prefer viewModelScope/lifecycleScope.',
        });
      }
      if (/android:usesCleartextTraffic="true"|http:\/\/(?!localhost|127\.0\.0\.1)/i.test(rawLine)) {
        findings.push({
          file: f.path,
          line: lineNum,
          severity: 'medium',
          issue: 'Cleartext HTTP URL or flag detected; prefer HTTPS.',
        });
      }
      if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(rawLine)) {
        findings.push({
          file: f.path,
          line: lineNum,
          severity: 'low',
          issue: 'Empty catch block silently swallows errors.',
        });
      }
    });
  }

  return { scannedFiles: files.length, findings };
}

export function runAndroidApkAuditReport(): AndroidAuditReport {
  const files = listProjectFiles().filter((f) => !isSensitiveFilePath(f.path));
  const manifests = files.filter((f) => f.name.toLowerCase() === 'androidmanifest.xml');
  const gradleFiles = files.filter((f) => /gradle(\.kts)?$/i.test(f.name));
  const kotlinJava = files.filter((f) => /\.(kt|java)$/i.test(f.path));
  const workflows = files.filter(
    (f) => f.path.includes('.github/workflows/') && /\.(yml|yaml)$/i.test(f.path)
  );

  if (files.length === 0) {
    return {
      scannedFiles: 0,
      manifestCount: 0,
      gradleCount: 0,
      kotlinJavaCount: 0,
      workflowCount: 0,
      minSdk: null,
      targetSdk: null,
      compileSdk: null,
      permissions: [],
      apkCiReady: false,
      findings: [],
      note: 'No project files stored yet. Sync from GitHub or upload your Android files to run the APK audit.',
    };
  }

  let minSdk: string | null = null;
  let targetSdk: string | null = null;
  let compileSdk: string | null = null;
  const permissionsSet = new Set<string>();
  const findings: AndroidAuditFinding[] = [];

  for (const g of gradleFiles) {
    const minMatch = g.content.match(/minSdk(?:Version)?\s*[=\s(]\s*(\d+)/);
    const targetMatch = g.content.match(/targetSdk(?:Version)?\s*[=\s(]\s*(\d+)/);
    const compileMatch = g.content.match(/compileSdk(?:Version)?\s*[=\s(]\s*(\d+)/);
    if (minMatch && !minSdk) minSdk = minMatch[1];
    if (targetMatch && !targetSdk) targetSdk = targetMatch[1];
    if (compileMatch && !compileSdk) compileSdk = compileMatch[1];

    if (/minifyEnabled\s*=\s*false|minifyEnabled\s+false/i.test(g.content)) {
      findings.push({
        category: 'gradle',
        severity: 'low',
        file: g.path,
        line: 1,
        title: 'Release code shrinking (R8/ProGuard) is disabled',
        recommendation: 'Enable isMinifyEnabled = true in release buildTypes to shrink APK size and obfuscate code.',
      });
    }
    if (/implementation\s*\(\s*["'][^"']+:\+["']\s*\)/.test(g.content)) {
      findings.push({
        category: 'gradle',
        severity: 'medium',
        file: g.path,
        line: 1,
        title: 'Dynamic (+) dependency version detected in Gradle',
        recommendation: 'Pin exact dependency versions for reproducible APK builds.',
      });
    }
  }

  for (const m of manifests) {
    const permMatches = m.content.matchAll(/uses-permission[^>]*android:name=["']([^"']+)["']/g);
    for (const pm of permMatches) {
      permissionsSet.add(pm[1].replace('android.permission.', ''));
    }
    const lines = m.content.split('\n');
    lines.forEach((rawLine, idx) => {
      if (/android:usesCleartextTraffic\s*=\s*["']true["']/.test(rawLine)) {
        findings.push({
          category: 'security',
          severity: 'high',
          file: m.path,
          line: idx + 1,
          title: 'Cleartext HTTP traffic allowed in AndroidManifest',
          recommendation: 'Set android:usesCleartextTraffic="false" and enforce HTTPS endpoints.',
        });
      }
      if (/android:debuggable\s*=\s*["']true["']/.test(rawLine)) {
        findings.push({
          category: 'security',
          severity: 'high',
          file: m.path,
          line: idx + 1,
          title: 'android:debuggable="true" hardcoded in manifest',
          recommendation: 'Remove android:debuggable="true" so release APKs are never shipped debuggable.',
        });
      }
    });
    const hasIntentFilter = /<intent-filter>/.test(m.content);
    const hasExported = /android:exported=/.test(m.content);
    if (hasIntentFilter && !hasExported) {
      findings.push({
        category: 'manifest',
        severity: 'high',
        file: m.path,
        line: 1,
        title: 'Component with intent-filter missing android:exported attribute',
        recommendation: 'Android 12+ (API 31+) fails installation without explicit android:exported="true|false".',
      });
    }
  }

  for (const src of kotlinJava) {
    const sec = runStaticSafetyScan(src.path, src.content);
    for (const msg of sec.findings) {
      findings.push({
        category: 'security',
        severity: 'high',
        file: src.path,
        line: 1,
        title: msg,
        recommendation: 'Move secrets/keys out of client APK code into secure backend endpoints or BuildConfig.',
      });
    }
    const lines = src.content.split('\n');
    lines.forEach((rawLine, idx) => {
      const lineNum = idx + 1;
      if (/\bGlobalScope\.launch\b/.test(rawLine)) {
        findings.push({
          category: 'kotlin',
          severity: 'medium',
          file: src.path,
          line: lineNum,
          title: 'GlobalScope.launch can leak Activities/ViewModels',
          recommendation: 'Replace GlobalScope with lifecycleScope or viewModelScope.',
        });
      }
      if (/runBlocking\s*\{/.test(rawLine)) {
        findings.push({
          category: 'kotlin',
          severity: 'medium',
          file: src.path,
          line: lineNum,
          title: 'runBlocking detected (potential UI freeze / ANR risk)',
          recommendation: 'Use suspend functions with Dispatchers.IO instead of blocking the calling thread.',
        });
      }
      if (/\.(kt)$/i.test(src.path) && rawLine.includes('!!')) {
        findings.push({
          category: 'kotlin',
          severity: 'medium',
          file: src.path,
          line: lineNum,
          title: 'Kotlin non-null assertion (!!) crash risk',
          recommendation: 'Use safe calls (?.) or let/elvis (?:) fallback instead of (!!).',
        });
      }
    });
  }

  const apkCiReady = workflows.some((w) => /assemble(Debug|Release)|bundleRelease|gradle/i.test(w.content));
  if (!apkCiReady) {
    findings.push({
      category: 'ci_build',
      severity: 'low',
      file: '.github/workflows/android-apk.yml',
      line: 1,
      title: workflows.length === 0 ? 'No GitHub Actions APK build workflow found in stored files' : 'Workflow found without assembleDebug/assembleRelease step',
      recommendation: 'Add a Gradle assembleDebug/assembleRelease GitHub Actions workflow to build downloadable APK artifacts on feature branches.',
    });
  }

  return {
    scannedFiles: files.length,
    manifestCount: manifests.length,
    gradleCount: gradleFiles.length,
    kotlinJavaCount: kotlinJava.length,
    workflowCount: workflows.length,
    minSdk,
    targetSdk,
    compileSdk,
    permissions: Array.from(permissionsSet),
    apkCiReady,
    findings: findings.slice(0, 60),
  };
}

export async function runWikipediaSearchQuery(
  query: string,
  language = 'en'
): Promise<{
  query: string;
  language: 'en' | 'hi';
  articles: Array<{ title: string; summary: string; url: string }>;
}> {
  const cleanQuery = query.trim();
  if (!cleanQuery) throw new Error('Search query is required.');
  const lang: 'en' | 'hi' = language === 'hi' ? 'hi' : 'en';

  const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    cleanQuery
  )}&utf8=1&format=json&srlimit=3`;
  const sRes = await fetch(searchUrl, {
    headers: { 'User-Agent': 'Nexora-AI-Studio/1.0' },
    signal: AbortSignal.timeout(10000),
  });
  if (!sRes.ok) throw new Error(`Wikipedia search HTTP ${sRes.status}`);
  const sJson = (await sRes.json()) as {
    query?: { search?: Array<{ title: string; snippet: string }> };
  };
  const hits = sJson.query?.search || [];

  const articles: Array<{ title: string; summary: string; url: string }> = [];
  for (const h of hits.slice(0, 3)) {
    const sumUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
      h.title.replace(/ /g, '_')
    )}`;
    const sumRes = await fetch(sumUrl, {
      headers: { 'User-Agent': 'Nexora-AI-Studio/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (sumRes.ok) {
      const sumData = (await sumRes.json()) as {
        title?: string;
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      };
      articles.push({
        title: sumData.title || h.title,
        summary: (sumData.extract || h.snippet.replace(/<[^>]+>/g, '')).slice(0, 1200),
        url:
          sumData.content_urls?.desktop?.page ||
          `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}`,
      });
    } else {
      articles.push({
        title: h.title,
        summary: h.snippet.replace(/<[^>]+>/g, ''),
        url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}`,
      });
    }
  }
  return { query: cleanQuery, language: lang, articles };
}

export async function runWebSearchQuery(query: string): Promise<{
  query: string;
  results: Array<{ title: string; snippet: string; url: string }>;
}> {
  const cleanQuery = query.trim();
  if (!cleanQuery) throw new Error('Search query is required.');
  const results: Array<{ title: string; snippet: string; url: string }> = [];

  try {
    const ddgHtmlRes = await fetch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NexoraAIStudio/1.0)',
          Accept: 'text/html',
        },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (ddgHtmlRes.ok) {
      const html = await ddgHtmlRes.text();
      const linkMatches = Array.from(
        html.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)
      );
      const snippetMatches = Array.from(
        html.matchAll(/<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)
      );
      for (let idx = 0; idx < Math.min(linkMatches.length, 5); idx++) {
        let rawHref = linkMatches[idx][1] || '';
        const uddgMatch = rawHref.match(/[?&]uddg=([^&]+)/);
        if (uddgMatch) rawHref = decodeURIComponent(uddgMatch[1]);
        const title = linkMatches[idx][2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        const snippet = (snippetMatches[idx]?.[1] || '')
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (rawHref.startsWith('http') && title) {
          results.push({ title, snippet: redactSecrets(snippet), url: rawHref });
        }
      }
    }
  } catch {
    // Fallback to DuckDuckGo Instant Answer JSON
  }

  if (results.length === 0) {
    const iaRes = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (iaRes.ok) {
      const ia = (await iaRes.json()) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      };
      if (ia.AbstractText && ia.AbstractURL) {
        results.push({
          title: ia.Heading || cleanQuery,
          snippet: ia.AbstractText,
          url: ia.AbstractURL,
        });
      }
      for (const rt of (ia.RelatedTopics || []).slice(0, 4)) {
        if (rt.Text && rt.FirstURL) {
          results.push({
            title: rt.Text.slice(0, 80),
            snippet: rt.Text,
            url: rt.FirstURL,
          });
        }
      }
    }
  }

  return { query: cleanQuery, results };
}

export async function executeStudioTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<{ output: Record<string, unknown>; record: ToolInvocationRecord }> {
  const timestamp = new Date().toISOString();
  const allowedTools = new Set(getAuthorizedTools(ctx.permissions).map((t) => t.name));

  if (!allowedTools.has(toolName)) {
    const msg = `Permission denied: ${ctx.assistantName} is not authorized to use tool "${toolName}".`;
    return {
      output: { error: msg },
      record: {
        tool: toolName,
        input: JSON.stringify(args),
        success: false,
        summary: msg,
        timestamp,
      },
    };
  }

  try {
    if (toolName === 'inspect_workspace_tree') {
      const files = listProjectFiles().filter((f) => !isSensitiveFilePath(f.path));
      const localTree = files.map((f) => ({
        path: f.path,
        language: f.language,
        lines: f.content.split('\n').length,
        size: f.size,
        source: f.source,
      }));

      let githubTree: Array<{ path: string; size?: number }> = [];
      let githubNote: string | null = null;

      if (args.include_github) {
        const gh = getGitHubRow();
        const repo = gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro';
        if (!isValidGitHubRepo(repo)) {
          throw new Error('Invalid GitHub repository format.');
        }
        const branch = String(args.branch || gh.selected_branch || 'grok/team-studio');
        const headers: Record<string, string> = {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Nexora-AI-Studio',
        };
        if (gh.token) headers.Authorization = `Bearer ${gh.token}`;
        const tRes = await fetch(
          `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
          { headers, signal: AbortSignal.timeout(10000) }
        );
        if (tRes.ok) {
          const tData = (await tRes.json()) as {
            tree?: Array<{ path: string; type: string; size?: number }>;
          };
          githubTree = (tData.tree || [])
            .filter((x) => x.type === 'blob' && !isSensitiveFilePath(x.path))
            .slice(0, 120)
            .map((x) => ({ path: x.path, size: x.size }));
        } else {
          githubNote = `GitHub tree lookup returned HTTP ${tRes.status}.`;
        }
      }

      return {
        output: {
          storedFileCount: localTree.length,
          storedFiles: localTree,
          githubFileCount: githubTree.length,
          githubFiles: githubTree,
          githubNote,
        },
        record: {
          tool: toolName,
          input: args.include_github ? 'local+github' : 'local',
          success: true,
          summary: `Inspected ${localTree.length} stored file(s)${
            githubTree.length ? ` and ${githubTree.length} GitHub file(s)` : ''
          }.`,
          timestamp,
        },
      };
    }

    if (toolName === 'search_project_files') {
      const query = String(args.query || '').trim();
      const queryLower = query.toLowerCase();
      const files = listProjectFiles().filter((f) => !isSensitiveFilePath(f.path));
      if (files.length === 0) {
        return {
          output: { matches: [], note: 'No project files are currently stored in Project Files.' },
          record: {
            tool: toolName,
            input: query,
            success: true,
            summary: 'Searched project files (0 files stored yet).',
            timestamp,
          },
        };
      }

      const matches: Array<{
        path: string;
        language: string;
        lineNumber: number;
        lineText: string;
      }> = [];
      for (const f of files) {
        if (f.path.toLowerCase().includes(queryLower)) {
          matches.push({
            path: f.path,
            language: f.language,
            lineNumber: 1,
            lineText: `[Filename match] ${f.path}`,
          });
        }
        const lines = f.content.split('\n');
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(queryLower)) {
            matches.push({
              path: f.path,
              language: f.language,
              lineNumber: i + 1,
              lineText: redactSecrets(lines[i].trim().slice(0, 220)),
            });
            if (matches.length >= 30) break;
          }
        }
        if (matches.length >= 30) break;
      }

      return {
        output: { totalFiles: files.length, matches },
        record: {
          tool: toolName,
          input: query,
          success: true,
          summary: `Found ${matches.length} line match(es) across ${files.length} file(s).`,
          filesTouched: Array.from(new Set(matches.map((m) => m.path))),
          timestamp,
        },
      };
    }

    if (toolName === 'read_project_file') {
      const target = String(args.path || '').trim();
      if (isSensitiveFilePath(target)) {
        return {
          output: { error: 'Access blocked: sensitive credential or keystore files cannot be read by AI agents.' },
          record: {
            tool: toolName,
            input: target,
            success: false,
            summary: `Blocked sensitive file read (${target}).`,
            timestamp,
          },
        };
      }
      const files = listProjectFiles().filter((f) => !isSensitiveFilePath(f.path));
      const found =
        files.find((f) => f.path === target) ||
        files.find((f) => f.path.toLowerCase().endsWith(target.toLowerCase())) ||
        files.find((f) => f.name.toLowerCase() === target.toLowerCase());

      if (!found) {
        return {
          output: { error: `File not found in saved Project Files: "${target}".` },
          record: {
            tool: toolName,
            input: target,
            success: false,
            summary: `File "${target}" not found in Project Files.`,
            timestamp,
          },
        };
      }

      const allLines = found.content.split('\n');
      const startLine = Math.max(1, Number(args.start_line || 1));
      const endLine = Math.min(
        allLines.length,
        Number(args.end_line || Math.min(allLines.length, startLine + 350))
      );
      const numbered = allLines
        .slice(startLine - 1, endLine)
        .map((line, idx) => `${startLine + idx}: ${line}`)
        .join('\n')
        .slice(0, 20000);

      return {
        output: {
          path: found.path,
          language: found.language,
          totalLines: allLines.length,
          showingLines: `${startLine}-${endLine}`,
          content: redactSecrets(numbered),
        },
        record: {
          tool: toolName,
          input: found.path,
          success: true,
          summary: `Read ${found.path} lines ${startLine}-${endLine} of ${allLines.length}.`,
          filesTouched: [found.path],
          timestamp,
        },
      };
    }

    if (toolName === 'run_code_diagnostics') {
      const target = String(args.path || '').trim();
      const scan = runProjectDiagnosticsScan(target);
      if (scan.scannedFiles === 0) {
        return {
          output: {
            scannedFiles: 0,
            findings: [],
            note: scan.note,
          },
          record: {
            tool: toolName,
            input: target || 'all',
            success: true,
            summary: 'No stored files available to scan yet.',
            timestamp,
          },
        };
      }

      return {
        output: {
          scannedFiles: scan.scannedFiles,
          findingCount: scan.findings.length,
          findings: scan.findings.slice(0, 40),
        },
        record: {
          tool: toolName,
          input: target || 'all',
          success: true,
          summary: `Scanned ${scan.scannedFiles} file(s); found ${scan.findings.length} diagnostic item(s).`,
          filesTouched: Array.from(new Set(scan.findings.map((x) => x.file))),
          timestamp,
        },
      };
    }

    if (toolName === 'propose_file_change') {
      const filePath = sanitizeSafeRepoPath(String(args.file_path || ''));
      const proposedContent = redactSecrets(String(args.proposed_content || ''));
      const summary = redactSecrets(String(args.summary || 'Proposed update'));
      if (!filePath || !proposedContent) {
        throw new Error('Valid safe file_path and proposed_content are required.');
      }
      if (isSensitiveFilePath(filePath)) {
        throw new Error('Proposing changes to sensitive secret or keystore files is blocked.');
      }

      const existing = listProjectFiles().find((f) => f.path === filePath);
      const asst = getAssistantById(ctx.assistantId);
      const id = crypto.randomUUID();
      db.prepare(`
        INSERT INTO pending_patches (id, file_path, original_content, proposed_content, summary, assistant_id, assistant_name, provider_used, task_id, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(
        id,
        filePath,
        existing ? existing.content : '',
        proposedContent,
        summary,
        ctx.assistantId,
        ctx.assistantName,
        asst?.provider || '',
        ctx.taskId || null,
        timestamp
      );

      recordAuditEntry({
        actor: ctx.assistantName,
        provider: asst?.provider || '',
        action: 'propose_patch',
        target: filePath,
        status: 'proposed',
        details: summary,
        commitSha: null,
      });

      return {
        output: {
          patchId: id,
          status: 'Waiting for user approval',
          filePath,
          summary,
        },
        record: {
          tool: toolName,
          input: filePath,
          success: true,
          summary: `Created pending patch for ${filePath} (requires user approval).`,
          filesTouched: [filePath],
          timestamp,
        },
      };
    }

    if (toolName === 'analyze_android_project') {
      const files = listProjectFiles().filter((f) => !isSensitiveFilePath(f.path));
      if (files.length === 0) {
        return {
          output: {
            error: 'No project files imported yet. Import files or sync from GitHub in Project Files.',
          },
          record: {
            tool: toolName,
            input: String(args.focus || 'general'),
            success: false,
            summary: 'No project files available to analyze.',
            timestamp,
          },
        };
      }

      const manifests = files.filter((f) => f.name.toLowerCase() === 'androidmanifest.xml');
      const gradleFiles = files.filter((f) => f.name.toLowerCase().includes('gradle'));
      const kotlinJava = files.filter((f) => f.path.endsWith('.kt') || f.path.endsWith('.java'));
      const layouts = files.filter((f) => f.path.includes('/res/layout/') && f.path.endsWith('.xml'));

      const riskyPatterns: Array<{ file: string; indicator: string }> = [];
      for (const f of kotlinJava) {
        if (f.content.includes('!!')) riskyPatterns.push({ file: f.path, indicator: 'Non-null assertion (!!) found' });
        if (f.content.includes('NullPointerException') || f.content.includes('MainScope()')) {
          riskyPatterns.push({ file: f.path, indicator: 'Potential lifecycle/coroutine scope issue' });
        }
        if (f.content.includes('runOnUiThread') || f.content.includes('NetworkOnMainThread')) {
          riskyPatterns.push({ file: f.path, indicator: 'Main-thread UI/network pattern' });
        }
        if (f.content.includes('finish()') || f.content.includes('System.exit')) {
          riskyPatterns.push({ file: f.path, indicator: 'Explicit activity finish/exit call' });
        }
      }

      const auditReport = runAndroidApkAuditReport();
      return {
        output: {
          totalFiles: files.length,
          manifests: manifests.map((m) => ({ path: m.path, excerpt: redactSecrets(m.content.slice(0, 3000)) })),
          gradleFiles: gradleFiles.map((g) => ({ path: g.path, excerpt: redactSecrets(g.content.slice(0, 3000)) })),
          sourceFilePaths: kotlinJava.map((s) => s.path),
          layoutFiles: layouts.map((l) => l.path),
          detectedPatterns: riskyPatterns.slice(0, 25),
          auditReport,
        },
        record: {
          tool: toolName,
          input: String(args.focus || 'general'),
          success: true,
          summary: `Analyzed ${files.length} files (${kotlinJava.length} Kotlin/Java, ${gradleFiles.length} Gradle, ${manifests.length} Manifest, ${auditReport.findings.length} audit findings).`,
          filesTouched: [...manifests, ...gradleFiles, ...kotlinJava.slice(0, 8)].map((f) => f.path),
          timestamp,
        },
      };
    }

    if (toolName === 'github_inspect_repo') {
      const gh = getGitHubRow();
      const repo = gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro';
      if (!isValidGitHubRepo(repo)) {
        throw new Error('Invalid GitHub repository format.');
      }
      const branch = String(args.branch || gh.selected_branch || 'grok/team-studio');
      const rawPath = String(args.path ?? gh.project_dir ?? 'team-studio/').trim();
      const reqPath = rawPath === '' || rawPath === '/' ? '' : sanitizeSafeRepoPath(rawPath) ?? '';
      if (rawPath !== '' && rawPath !== '/' && !reqPath) {
        throw new Error('Invalid repository path.');
      }
      if (isSensitiveFilePath(reqPath)) {
        throw new Error('Blocked access to sensitive credential file.');
      }
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'JARVIS-AI-Team-Studio',
      };
      if (gh.token) {
        headers.Authorization = `Bearer ${gh.token}`;
      }

      const apiUrl = `https://api.github.com/repos/${repo}/contents/${reqPath}?ref=${encodeURIComponent(branch)}`;
      const res = await fetch(apiUrl, { headers, signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        const errBody = await res.text();
        return {
          output: {
            error: `GitHub API returned ${res.status}: ${redactSecrets(errBody.slice(0, 300))}`,
            repo,
            branch,
          },
          record: {
            tool: toolName,
            input: `${repo}@${branch}:${reqPath || '/'}`,
            success: false,
            summary: `GitHub inspection failed (${res.status}).`,
            timestamp,
          },
        };
      }

      const data = await res.json();
      if (Array.isArray(data)) {
        const entries = data
          .filter((item: { path: string }) => !isSensitiveFilePath(item.path))
          .slice(0, 60)
          .map((item: { path: string; type: string; size: number }) => ({
            path: item.path,
            type: item.type,
            size: item.size,
          }));
        return {
          output: { repo, branch, path: reqPath || '/', entries },
          record: {
            tool: toolName,
            input: `${repo}@${branch}:${reqPath || '/'}`,
            success: true,
            summary: `Listed ${entries.length} item(s) in ${repo}/${reqPath || ''}.`,
            sources: [{ title: `GitHub: ${repo}`, uri: `https://github.com/${repo}/tree/${branch}/${reqPath}` }],
            timestamp,
          },
        };
      }

      const content =
        data.encoding === 'base64' && data.content
          ? redactSecrets(Buffer.from(String(data.content), 'base64').toString('utf8').slice(0, 16000))
          : '';
      return {
        output: { repo, branch, path: data.path, size: data.size, content },
        record: {
          tool: toolName,
          input: `${repo}@${branch}:${reqPath}`,
          success: true,
          summary: `Read ${data.path} from GitHub (${repo}).`,
          sources: [{ title: `GitHub: ${data.path}`, uri: data.html_url || `https://github.com/${repo}` }],
          filesTouched: [String(data.path)],
          timestamp,
        },
      };
    }

    if (toolName === 'read_website') {
      const rawUrl = String(args.url || '').trim();
      let currentUrl = await validatePublicHttpUrl(rawUrl);
      let response: Response | null = null;
      for (let hop = 0; hop <= 3; hop++) {
        const candidate = await fetch(currentUrl.toString(), {
          redirect: 'manual',
          signal: AbortSignal.timeout(12000),
          headers: { 'User-Agent': 'JARVIS-AI-Team-Studio/1.0' },
        });
        if (candidate.status >= 300 && candidate.status < 400) {
          const location = candidate.headers.get('location');
          if (!location || hop === 3) {
            throw new Error('Blocked unsafe or excessive HTTP redirects.');
          }
          const resolvedRedirect = new URL(location, currentUrl).toString();
          currentUrl = await validatePublicHttpUrl(resolvedRedirect);
          continue;
        }
        response = candidate;
        break;
      }
      if (!response) {
        throw new Error('Failed to fetch website.');
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      const rawHtml = await response.text();
      const textOnly = redactSecrets(
        rawHtml
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 12000)
      );

      return {
        output: { url: currentUrl.toString(), excerpt: textOnly },
        record: {
          tool: toolName,
          input: currentUrl.toString(),
          success: true,
          summary: `Fetched ${currentUrl.hostname} (${textOnly.length} chars).`,
          sources: [{ title: currentUrl.hostname, uri: currentUrl.toString() }],
          timestamp,
        },
      };
    }

    if (toolName === 'wikipedia_search') {
      const query = String(args.query || '').trim();
      const lang = String(args.language || 'en').toLowerCase() === 'hi' ? 'hi' : 'en';
      const wiki = await runWikipediaSearchQuery(query, lang);
      const sources = wiki.articles.map((a) => ({ title: `Wikipedia: ${a.title}`, uri: a.url }));
      return {
        output: wiki,
        record: {
          tool: toolName,
          input: `${wiki.language}:${wiki.query}`,
          success: true,
          summary: `Found ${wiki.articles.length} Wikipedia article(s) for "${wiki.query}".`,
          sources,
          timestamp,
        },
      };
    }

    if (toolName === 'web_search') {
      const query = String(args.query || '').trim();
      const web = await runWebSearchQuery(query);
      const sources = web.results.map((r) => ({ title: r.title, uri: r.url }));
      return {
        output: web,
        record: {
          tool: toolName,
          input: web.query,
          success: true,
          summary: `Web search returned ${web.results.length} result(s) for "${web.query}".`,
          sources,
          timestamp,
        },
      };
    }

    if (toolName === 'check_github_builds') {
      const gh = getGitHubRow();
      const repo = gh.selected_repo || 'ganpatpurimnagar-hub/Jarvis-pro';
      if (!isValidGitHubRepo(repo)) {
        throw new Error('Invalid GitHub repository format.');
      }
      const branch = String(args.branch || gh.working_branch || 'grok/team-studio');
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Nexora-AI-Studio',
      };
      if (gh.token) headers.Authorization = `Bearer ${gh.token}`;

      const runsRes = await fetch(
        `https://api.github.com/repos/${repo}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=5`,
        { headers, signal: AbortSignal.timeout(10000) }
      );
      if (!runsRes.ok) {
        return {
          output: {
            repo,
            branch,
            error: `GitHub Actions API returned HTTP ${runsRes.status}. Connect GitHub OAuth if the repository is private.`,
          },
          record: {
            tool: toolName,
            input: `${repo}@${branch}`,
            success: false,
            summary: `GitHub build check returned HTTP ${runsRes.status}.`,
            timestamp,
          },
        };
      }
      const data = (await runsRes.json()) as {
        workflow_runs?: Array<{
          id: number;
          name: string;
          status: string;
          conclusion: string | null;
          html_url: string;
          created_at: string;
        }>;
      };
      const runs = (data.workflow_runs || []).slice(0, 5).map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        conclusion: r.conclusion,
        url: r.html_url,
        createdAt: r.created_at,
      }));
      return {
        output: { repo, branch, runs },
        record: {
          tool: toolName,
          input: `${repo}@${branch}`,
          success: true,
          summary: `Found ${runs.length} GitHub Actions run(s) on ${branch}.`,
          sources: runs.map((r) => ({ title: `${r.name} (${r.conclusion || r.status})`, uri: r.url })),
          timestamp,
        },
      };
    }

    return {
      output: { error: `Unknown tool: ${toolName}` },
      record: {
        tool: toolName,
        input: JSON.stringify(args),
        success: false,
        summary: `Unknown tool: ${toolName}`,
        timestamp,
      },
    };
  } catch (err) {
    const message = redactSecrets(err instanceof Error ? err.message : String(err));
    return {
      output: { error: message },
      record: {
        tool: toolName,
        input: JSON.stringify(args),
        success: false,
        summary: `Tool error: ${message}`,
        timestamp,
      },
    };
  }
}
