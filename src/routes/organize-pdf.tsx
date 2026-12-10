import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { useOrganize } from '~/tools/views/organize';

export const Route = createFileRoute('/organize-pdf')({
  ...toolRoute('organize-pdf'),
  component: () => <ToolPage id='organize-pdf' useTool={useOrganize} />
});
