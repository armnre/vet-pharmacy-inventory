import { Navigate, createFileRoute } from '@tanstack/react-router';

/** Controlled-drugs register was removed at the client's request; old links land on the menu. */
export const Route = createFileRoute('/_app/more/controlled')({ component: () => <Navigate to="/more" replace /> });
