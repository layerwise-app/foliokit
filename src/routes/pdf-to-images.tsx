import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { usePdfToImages } from '~/tools/views/pdf-to-images';

export const Route = createFileRoute('/pdf-to-images')({
  ...toolRoute('pdf-to-images'),
  component: () => <ToolPage id='pdf-to-images' useTool={usePdfToImages} />
});
