import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { useCompress } from '~/tools/views/compress';

export const Route = createFileRoute('/compress-pdf')({
  ...toolRoute('compress-pdf'),
  component: () => <ToolPage id='compress-pdf' useTool={useCompress} />
});
