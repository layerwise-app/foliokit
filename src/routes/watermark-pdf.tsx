import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { useWatermark } from '~/tools/views/watermark';

export const Route = createFileRoute('/watermark-pdf')({
  ...toolRoute('watermark-pdf'),
  component: () => <ToolPage id='watermark-pdf' useTool={useWatermark} />
});
