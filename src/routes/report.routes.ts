import { Router } from 'express';
import { reportController } from '../controllers/report.controller';
import { requireAuth, requireAdmin } from '../middleware/auth.middleware';

const router = Router();

router.post(['/api/reports', '/api/reports/', '/reports', '/reports/'], requireAuth, (req, res) =>
  reportController.createReport(req, res)
);
router.get(['/api/reports', '/api/reports/', '/reports', '/reports/'], requireAuth, requireAdmin, (req, res) =>
  reportController.getReports(req, res)
);

export default router;
