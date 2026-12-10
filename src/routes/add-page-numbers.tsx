import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { usePageNumbers } from '~/tools/views/page-numbers';

export const Route = createFileRoute('/add-page-numbers')({
  ...toolRoute('add-page-numbers'),
  component: () => <ToolPage id='add-page-numbers' useTool={usePageNumbers} />
});
