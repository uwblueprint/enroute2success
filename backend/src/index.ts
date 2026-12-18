import 'dotenv/config';
import http from 'node:http';
import express, { type RequestHandler } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import { expressMiddleware } from '@as-integrations/express5';
import { schema } from './graphql';
import { createContext, type GraphQLContext } from './graphql/context';
import { prisma } from './prisma';
import { getAccountSetupBaseUrl } from './utils/accountSetupTokens';
import { getPasswordResetBaseUrl } from './utils/authTokens';

const PORT = Number(process.env.PORT ?? 4000);
const CORS_ORIGIN = process.env.CORS_ORIGIN ?? 'http://localhost:5173';

const requireJsonGraphQLPost: RequestHandler = (req, res, next) => {
  if (req.method === 'POST' && !req.is('application/json')) {
    res.status(415).json({ errors: [{ message: 'Content-Type must be application/json' }] });
    return;
  }

  next();
};

async function main() {
  // Reject invalid email links before accepting requests.
  getAccountSetupBaseUrl();
  if (process.env.NODE_ENV === 'production' || process.env.PASSWORD_RESET_URL !== undefined) {
    getPasswordResetBaseUrl();
  }

  const app = express();
  // Apollo Server drains this httpServer on shutdown for graceful exit.
  const httpServer = http.createServer(app);

  const apolloServer = new ApolloServer<GraphQLContext>({
    schema,
    csrfPrevention: true,
    plugins: [ApolloServerPluginDrainHttpServer({ httpServer })],
  });
  await apolloServer.start();

  app.use(
    '/graphql',
    cors({ origin: CORS_ORIGIN, credentials: true }),
    requireJsonGraphQLPost,
    express.json(),
    cookieParser(),
    expressMiddleware(apolloServer, {
      context: createContext,
    })
  );

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  await new Promise<void>((resolve) => httpServer.listen(PORT, resolve));
  console.log(`🚀 Backend ready at http://localhost:${PORT}`);
  console.log(`🚀 GraphQL endpoint: http://localhost:${PORT}/graphql`);

  const shutdown = async () => {
    console.log('Shutting down...');
    await prisma.$disconnect();
    httpServer.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
