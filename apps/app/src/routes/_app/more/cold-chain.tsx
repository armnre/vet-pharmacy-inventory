import { Navigate, createFileRoute } from '@tanstack/react-router';

/** Cold-chain monitoring was removed at the client's request; old links land on the menu. */
export const Route = createFileRoute('/_app/more/cold-chain')({ component: () => <Navigate to="/more" replace /> });
