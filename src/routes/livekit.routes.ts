import { Router } from 'express';
import { livekitController } from '../controllers/livekit.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.post(['/api/livekit/token', '/api/livekit/token/', '/livekit/token', '/livekit/token/'], requireAuth, (req, res) =>
  livekitController.getToken(req, res)
);

export default router;
