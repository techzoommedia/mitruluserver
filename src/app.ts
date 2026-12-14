import express from 'express';
import cors from 'cors';
import { isOriginAllowed } from './config/env';
import routes from './routes';

export function createApp(): express.Application {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`Origin not allowed by CORS: ${origin}`));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-mitrulu-client', 'x-mitrulu-encrypt', 'Accept'],
    })
  );

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Mount API & health routes
  app.use(routes);

  return app;
}

export default createApp;
