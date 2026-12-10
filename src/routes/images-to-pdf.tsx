import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { useImagesToPdf } from '~/tools/views/images-to-pdf';

export const Route = createFileRoute('/images-to-pdf')({
  ...toolRoute('images-to-pdf'),
  component: () => <ToolPage id='images-to-pdf' useTool={useImagesToPdf} />
});
