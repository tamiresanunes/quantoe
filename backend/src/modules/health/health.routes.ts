import type { FastifyInstance } from 'fastify';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  /** Verifica se a API está no ar e se consegue falar com o banco. */
  app.get('/health', async (_request, reply) => {
    try {
      await app.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'up' };
    } catch (error) {
      app.log.error({ err: error }, 'Banco de dados indisponível');
      return reply.status(503).send({ status: 'degraded', database: 'down' });
    }
  });
}
