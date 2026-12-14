/**
 * Home: the page intro (what the models do, with the "not a diagnosis" note
 * in the margin), the analyzer entry (UploadHero: drop zone and four
 * lettered samples, with notes on where to get an image), "What it looks
 * for" (the conditions of each model with their test AUC, from the
 * manifest, and the diabetic retinopathy severity sentence), "What it
 * cannot do" (numbered limits and the emergency box) and the questions.
 * Notes sit in the margin column on wide screens and under their block on
 * narrow ones.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { EmergencyNotice } from '../components/common/SafetyNotices.tsx'
import { conditionEntries, MODALITY_GROUP_LABEL, MODEL_KINDS } from '../components/content/conditionList.ts'
import { headlineSeveritySplit, severitySetName, type SeveritySplit } from '../components/content/modelCard.ts'
import { Chapter, Container, PageIntro } from '../components/layout/Container.tsx'
import { Noted, NoteRef } from '../components/layout/Noted.tsx'
import { Badge } from '../components/ui/Badge.tsx'
import { Accordion } from '../components/ui/Disclosure.tsx'
import { Table } from '../components/ui/Table.tsx'
import { faqItems } from '../content/faq.tsx'
import { CHILDREN_LIMIT_SHORT } from '../content/site.ts'
import { UploadHero } from '../features/analyzer/UploadHero.tsx'
import {
  diseaseTasks,
  formatBytes,
  formatMetric,
  totalDownloadBytes,
  useManifest,
  type Manifest,
  type ModelKind,
} from '../lib/manifest.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

/** "What it cannot do": a bold lead sentence, then the plain sentences. */
const HOME_LIMITS: { lead: string; text: string }[] = [
  {
    lead: 'It cannot examine your eye.',
    text: 'One photo or scan shows part of the retina at one moment. Many conditions need an eye pressure check, a visual field test or a dilated examination, so a Low result does not rule out eye disease.',
  },
  {
    lead: 'It was tested on research images, not in a clinic.',
    text: 'Accuracy on everyday images is usually lower, and the camera, focus and lighting all change the result.',
  },
  { lead: 'It is not for children.', text: CHILDREN_LIMIT_SHORT },
  {
    lead: 'It reads only color fundus photos and OCT B-scans.',
    text: 'Photos of the iris, the white of the eye or the eyelids will not work.',
  },
  {
    lead: 'It does not replace care.',
    text: 'Not an eye examination, not a diabetic eye screening program and not any treatment decision.',
  },
]

export default function Home() {
  usePageMeta({})
  const { manifest } = useManifest()
  const nFundus = conditionEntries(manifest, 'fundus').length
  const nOct = conditionEntries(manifest, 'oct').length

  return (
    <Container>
      <PageIntro
        title="What an AI model sees in a retinal photo or OCT scan"
        meta={manifest ? `models version ${manifest.version}` : undefined}
      />

      <Noted
        className="mt-7"
        n={1}
        note={
          <>
            OpthaAI is an educational screening aid. It is not a medical device, and nothing on this site replaces an eye
            examination. <Link to="/disclaimer">Terms and medical disclaimer</Link>.
          </>
        }
      >
        <p className="type-lead">
          Add a color fundus photo or an OCT B-scan of the retina. The models on this page give a separate estimate for each
          of {nFundus} conditions on a photo, or {nOct} on a scan, and show which parts of the image drove each estimate. It
          all runs in this browser tab: your image is not uploaded.
        </p>
        <p className="mt-4">
          It is a way to learn about your eyes, not a diagnosis.
          <NoteRef n={1} /> The models were tested on public research images and can be wrong in both directions, so take
          any result, high or low, to a qualified eye care professional.
        </p>
      </Noted>

      <Noted
        className="mt-10"
        noteClassName="lg:mt-0"
        note={
          <>
            <p>
              <strong className="font-semibold text-ink">Where do I get an image?</strong> From the clinic that took it: an
              optometrist, an ophthalmologist, a hospital eye department or a diabetic eye screening program. Ask for a
              digital copy.
            </p>
            <p>
              An ordinary phone photo of your eye will not work. It shows the front of the eye, and the models need the
              retina at the back.
            </p>
          </>
        }
      >
        <UploadHero />
      </Noted>

      <LooksFor manifest={manifest} />

      <Chapter title="What it cannot do" headingId="limits">
        <ol className="numbered max-w-[40rem]">
          {HOME_LIMITS.map((l) => (
            <li key={l.lead}>
              <strong>{l.lead}</strong> {l.text}
            </li>
          ))}
        </ol>
        <EmergencyNotice className="mt-8 max-w-[40rem]" />
      </Chapter>

      <Questions manifest={manifest} />
    </Container>
  )
}

/** "On Messidor-2 (not used for training), the diabetic retinopathy AUC was 0.840; 92% of the photos ..." */
function severityLine(split: SeveritySplit): string {
  const pct = (v: number) => `${Math.round(v * 100)}%`
  const auc = split.auc !== null ? `, the diabetic retinopathy AUC was ${formatMetric(split.auc, 'decimal', 3)};` : ','
  return `On ${severitySetName(split)}${split.external ? ' (not used for training)' : ''}${auc} ${pct(split.referable.value)} of the photos with moderate or worse diabetic retinopathy were flagged, but only ${pct(split.mild.value)} of those with mild (early) diabetic retinopathy.`
}

function ConditionTable({ kind, manifest }: { kind: ModelKind; manifest: Manifest | null }) {
  const entries = conditionEntries(manifest, kind)
  const tasks = manifest ? diseaseTasks(manifest.models[kind]) : []
  const label = MODALITY_GROUP_LABEL[kind]
  return (
    <Table
      variant="list"
      stickyFirstColumn={false}
      className="self-start"
      label={label}
      caption={
        <>
          {label} <span className="count">({entries.length})</span>
        </>
      }
    >
      <thead>
        <tr>
          <th scope="col">Condition</th>
          <th scope="col" className="num whitespace-nowrap">
            Test AUC
          </th>
        </tr>
      </thead>
      <tbody>
        {entries.map((c) => (
          <tr key={c.key}>
            <td>
              <Link to={c.href}>{c.name}</Link>
              {c.experimental ? (
                <>
                  {' '}
                  <Badge tone="experimental">Experimental</Badge>
                </>
              ) : null}
            </td>
            {/* Formatted as on the Models page (3 decimals), so both pages print the same number. */}
            <td className="num">{manifest ? formatMetric(tasks.find((t) => t.key === c.key)?.metrics?.auc, 'decimal') : null}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

function LooksFor({ manifest }: { manifest: Manifest | null }) {
  const fundus = manifest?.models.fundus
  const drTask = fundus?.tasks.find((t) => t.key === 'dr')
  const drSplit = fundus && drTask ? headlineSeveritySplit(drTask, Array.isArray(fundus.datasets) ? fundus.datasets : []) : null
  return (
    <Chapter title="What it looks for" id="looks-for">
      <Noted
        note={
          <>
            Test AUC is measured on images the models never saw in training: 1.000 would be perfect, 0.500 is chance. Expect
            lower accuracy on photos from other cameras and clinics. <Link to="/models">Every number on the Models page</Link>.
          </>
        }
      >
        <p>
          A small check first decides whether you added a fundus photo, an OCT scan or something else. Then one model reads
          photos and another reads scans. Each condition gets its own estimate, so the percentages do not add up to 100.
        </p>
      </Noted>
      <Noted
        className="mt-6"
        noteClassName="lg:mt-10"
        note={
          <>
            <Badge tone="experimental">Experimental</Badge> means the data are thin (few images with the condition, or one
            data source) or the model does clearly worse on one test dataset. Treat those estimates with extra caution. The
            Models page gives the reason for each.
          </>
        }
      >
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          {MODEL_KINDS.map((kind) => (
            <ConditionTable key={kind} kind={kind} manifest={manifest} />
          ))}
        </div>
        {drSplit ? (
          <p className="mt-4 font-serif text-[0.9375rem] leading-normal text-ink-2" data-testid="home-dr-severity">
            {severityLine(drSplit)} Keep up regular diabetic eye screening whatever the result.
          </p>
        ) : null}
      </Noted>
    </Chapter>
  )
}

function Questions({ manifest }: { manifest: Manifest | null }) {
  const items = faqItems({
    totalDownload: manifest ? formatBytes(totalDownloadBytes(manifest)) : null,
    stub: manifest?.stub ?? false,
    manifest,
  })
  return (
    <Chapter title="Questions" id="questions">
      <Accordion
        className="max-w-[40rem]"
        items={items.map((it) => ({
          id: it.id,
          summary: it.question,
          content: <div className="[&_strong]:font-semibold">{it.answer}</div>,
        }))}
      />
    </Chapter>
  )
}
