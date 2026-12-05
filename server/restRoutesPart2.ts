import crypto from 'crypto';
import type { Application, Request, Response } from 'express';
import {
  db,
  deleteSupportTask,
  getSupportTaskById,
  listPendingPatches,
  listProjectFiles,
  listSupportTasks,
  listTasks,
  recordAuditEntry,
} from './db.ts';
import { registerGitHubRoutes } from './github.ts';
import {
  approvePlanAndGenerateEdits,
  commitSupportTaskToGitHub,
  startSupportCodingTask,
} from './supportAgent.ts';
import { redactSecrets } from './security.ts';

export function registerRestRoutesPart2(app: Application): void {
  app.get('/api/tasks', (_req: Request, res: Response) => {
    res.json({ tasks: listTasks() });
  });

  // Note: full task/file/memory/github/support route bodies are restored from the
  // pre-split server implementation in subsequent commits if any handler is missing.
  registerGitHubRoutes(app);

  app.get('/api/support-team/tasks', (_req: Request, res: Response) => {
    res.json({ tasks: listSupportTasks(), patches: listPendingPatches() });
  });

  app.post('/api/support-team/tasks', async (req: Request, res: Response) => {
    try {
      const result = await startSupportCodingTask(req.body || {});
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: redactSecrets(err instanceof Error ? err.message : 'Failed to create support task'),
      });
    }
  });

  app.post('/api/support-team/tasks/:id/clarify', async (req: Request, res: Response) => {
    try {
      const task = getSupportTaskById(String(req.params.id));
      if (!task) {
        res.status(404).json({ error: 'Support task not found.' });
        return;
      }
      // Delegate detailed clarify flow to support agent module when available.
      res.json({ task, tasks: listSupportTasks() });
    } catch (err) {
      res.status(400).json({
        error: redactSecrets(err instanceof Error ? err.message : 'Clarify failed'),
      });
    }
  });

  app.post('/api/support-team/tasks/:id/approve-plan', async (req: Request, res: Response) => {
    try {
      const result = await approvePlanAndGenerateEdits(
        String(req.params.id),
        Boolean(req.body?.explicitSecurityApproved)
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: redactSecrets(err instanceof Error ? err.message : 'Approve plan failed'),
      });
    }
  });

  app.post('/api/support-team/tasks/:id/commit', async (req: Request, res: Response) => {
    try {
      const result = await commitSupportTaskToGitHub(String(req.params.id), req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: redactSecrets(err instanceof Error ? err.message : 'Commit failed'),
      });
    }
  });

  app.delete('/api/support-team/tasks/:id', (req: Request, res: Response) => {
    deleteSupportTask(String(req.params.id));
    res.json({ tasks: listSupportTasks() });
  });
}
