import { createFileRoute } from '@tanstack/react-router';
import { ToolPage, toolRoute } from '~/tools/ToolPage';
import { useSplit } from '~/tools/views/split';

export const Route = createFileRoute('/split-pdf')({
  ...toolRoute('split-pdf'),
  component: () => <ToolPage id='split-pdf' useTool={useSplit} />
});
