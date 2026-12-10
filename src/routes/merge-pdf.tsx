import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { useMerge } from '~/tools/views/merge';

export const Route = createFileRoute('/merge-pdf')({
  ...toolRoute('merge-pdf'),
  component: () => <ToolPage id='merge-pdf' useTool={useMerge} />
});
