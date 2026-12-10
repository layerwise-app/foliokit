import { Section, Segmented } from '~/components/kit/fields';
import { jobWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import type { ImageInput } from '~/engine/pdf/images';
import { layoutImagePage, type ImagesToPdfOptions } from '~/engine/pdf/layout';
import { normalizeQuarter } from '~/lib/utils';
import { usePersistentState } from '~/lib/device-store';
import { PageGrid } from '~/workspace/PageGrid';
import { useWorkspaceState, type PageItem, type SourceFile } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { FileList, InspectorIntro, KeyHint } from './shared';

function layoutFor(page: PageItem, file: SourceFile | undefined, o: ImagesToPdfOptions) {
  const img = file?.image ?? { width: 600, height: 800 };
  return layoutImagePage({ width: img.width, height: img.height, rotate: normalizeQuarter(page.rotation) }, o);
}

export const useImagesToPdf: ToolHook = ({ ws }) => {
  const files = useWorkspaceState(ws, (s) => s.files);
  const pages = useWorkspaceState(ws, (s) => s.pages);
  const [o, setO] = usePersistentState<ImagesToPdfOptions>('images-to-pdf', { pageSize: 'a4', orientation: 'auto', margin: 'small' });
  const caps = { reorder: true, rotate: true, remove: true, select: true };

  return {
    capabilities: caps,
    canvas: (
      <PageGrid
        ws={ws}
        capabilities={caps}
        label='Images, one per page'
        rotateSheet={false}
        aspect={(page, file) => {
          const l = layoutFor(page, file, o);
          return l.pageWidth / l.pageHeight;
        }}
        renderSheet={(page, file) => {
          if (!file?.image) return null;
          const l = layoutFor(page, file, o);
          const turn = normalizeQuarter(page.rotation);
          const turned = turn === 90 || turn === 270;
          return (
            <img
              src={file.image.thumbUrl}
              alt=''
              draggable={false}
              className='turn absolute max-w-none'
              style={{
                left: `${((l.x + l.width / 2) / l.pageWidth) * 100}%`,
                bottom: `${((l.y + l.height / 2) / l.pageHeight) * 100}%`,
                width: `${((turned ? l.height : l.width) / l.pageWidth) * 100}%`,
                height: `${((turned ? l.width : l.height) / l.pageHeight) * 100}%`,
                transform: `translate(-50%, 50%) rotate(${page.rotation}deg)`
              }}
            />
          );
        }}
      />
    ),
    inspector: (
      <>
        <InspectorIntro title='Images to PDF'>One image per page. JPEG and PNG go in untouched, at full resolution.</InspectorIntro>
        <Section title='Page size'>
          <Segmented
            label='Page size'
            value={o.pageSize}
            onChange={(pageSize) => setO({ ...o, pageSize })}
            options={[
              { value: 'a4', label: 'A4' },
              { value: 'letter', label: 'Letter' },
              { value: 'fit', label: 'Fit image' }
            ]}
          />
        </Section>
        <Section title='Orientation'>
          <Segmented
            label='Orientation'
            value={o.orientation}
            onChange={(orientation) => setO({ ...o, orientation })}
            options={[
              { value: 'portrait', label: 'Portrait' },
              { value: 'landscape', label: 'Landscape' },
              { value: 'auto', label: 'Auto' }
            ]}
          />
        </Section>
        <Section title='Margin'>
          <Segmented
            label='Margin'
            value={o.margin}
            onChange={(margin) => setO({ ...o, margin })}
            options={[
              { value: 'none', label: 'None' },
              { value: 'small', label: 'Small' },
              { value: 'large', label: 'Large' }
            ]}
          />
        </Section>
        {files.length > 1 ? (
          <Section title='Images'>
            <FileList ws={ws} />
          </Section>
        ) : null}
        <Section>
          <KeyHint />
        </Section>
      </>
    ),
    action: {
      label: pages.length > 1 ? `Create PDF from ${pages.length} images` : 'Create PDF',
      busyLabel: 'Building the PDF',
      run: async ({ signal, onProgress }) => {
        const state = ws.getState();
        const images: ImageInput[] = state.pages.map((p) => {
          const f = state.files.find((x) => x.id === p.fileId)!;
          const img = f.image!;
          return { name: f.name, kind: img.kind, bytes: img.bytes, width: img.width, height: img.height, rotate: normalizeQuarter(p.rotation) };
        });
        const base = state.files[0]?.name.replace(/\.[a-z0-9]+$/i, '') ?? 'images';
        const r = await jobWorker().call<{ files: OutputFile[] }>('images-to-pdf', { images, options: o, outputName: `${base}.pdf` }, { signal, onProgress });
        return { files: r.files };
      }
    }
  };
};
