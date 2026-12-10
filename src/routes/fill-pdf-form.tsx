import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { useFillForm } from '~/tools/views/fill-form';

export const Route = createFileRoute('/fill-pdf-form')({
  ...toolRoute('fill-pdf-form'),
  component: () => <ToolPage id='fill-pdf-form' useTool={useFillForm} />
});
