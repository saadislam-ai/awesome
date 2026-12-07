/**
 * Friendly list of files that could not be added (unsupported format, too
 * large, TIFF or DICOM, ...), with what to do instead.
 * By Dr. Saad Islam
 */
import { Callout } from '../../components/ui/Callout.tsx'
import { IconX } from '../../components/ui/icons.tsx'
import { shortName } from './files.ts'
import { analyzerStore, useAnalyzer } from './store.ts'

export function RejectedFiles() {
  const rejected = useAnalyzer((s) => s.rejected)
  if (rejected.length === 0) return null
  return (
    <Callout
      tone="warning"
      title={rejected.length === 1 ? 'One file could not be added' : `${rejected.length} files could not be added`}
      className="animate-fade-in"
      action={
        <button
          type="button"
          onClick={() => analyzerStore.dismissRejected()}
          className="-m-1 inline-flex h-9 w-9 items-center justify-center rounded-lg text-navy-700 hover:bg-white/70"
          aria-label="Dismiss this message"
        >
          <IconX size={18} />
        </button>
      }
    >
      <ul className="space-y-1.5" data-testid="rejected-files">
        {rejected.map((r) => (
          <li key={r.id}>
            <strong className="font-semibold break-all">{shortName(r.name)}</strong>: {r.message}
          </li>
        ))}
      </ul>
    </Callout>
  )
}
