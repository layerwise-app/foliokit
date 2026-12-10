import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { useSign } from '~/tools/views/sign';

export const Route = createFileRoute('/sign-pdf')({
  ...toolRoute('sign-pdf'),
  component: () => <ToolPage id='sign-pdf' useTool={useSign} />
});
