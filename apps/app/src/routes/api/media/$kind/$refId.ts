import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { handleMediaHttp } from '../../../../lib/media-http.server';

export const Route = createFileRoute('/api/media/$kind/$refId')({
  staticData: { description: 'Authenticated media streaming (Bearer session token): /api/media/proof/<eventId> for attendance proofs and /api/media/video/<usageId> for consumption videos; supports GET, HEAD and Range' },
  server: {
    middleware: [anyone],
    handlers: {
      ANY: async ({ request, params }) => handleMediaHttp(params.kind, params.refId, request),
    },
  },
});
