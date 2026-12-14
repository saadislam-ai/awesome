/**
 * Working out what is left before the upload (views/publish/readiness.ts)
 * from what is saved: the build results, the listing, the price plan and the
 * book. Nothing is built. The Ready? tab, the Checklist and the count on the
 * Publish button of the rail all use this, so they always agree.
 */
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { loadExportResults, loadListing, loadPricing, reachPlan, sourceStamp, type BuildContext, type Listing, type ReachPlan } from '@borderless/core';
import { useStore } from '../../state/store';
import { useSaving } from '../../state/saving';
import { useExportRun } from '../exportRun';
import { readiness, type ReadyBlock } from './readiness';
import { autoPageEstimates, withAutoEstimates } from './pageEstimates';

export interface ReadinessResult {
  blocks: ReadyBlock[];
  listing: Listing | null;
  plan: ReachPlan | null;
}

/** Read what is saved and work out, for each platform and format, what is left before the upload. */
export async function loadReadiness(ctx: BuildContext): Promise<ReadinessResult> {
  const project = ctx.project;
  const settings = await loadPricing(project);
  const [listing, plan, results, stamp] = await Promise.all([
    loadListing(project).catch(() => null),
    autoPageEstimates(project).then((auto) => reachPlan(ctx, withAutoEstimates(settings, auto))).catch(() => null),
    loadExportResults(project),
    sourceStamp(project).catch(() => null),
  ]);
  const blocks = readiness({ book: project.book, platforms: ctx.specs.platforms, register: ctx.isbnRegister ?? null, listing, plan, records: results.records, stamp });
  return { blocks, listing, plan };
}

/** The number of things left in all, for the open book: what the Ready? tab adds up. */
export function thingsLeft(blocks: ReadyBlock[]): number {
  return blocks.reduce((n, b) => n + b.items.length, 0);
}

interface ReadyCountState {
  /** The book the count belongs to. */
  bookDir: string | null;
  /** Things left before the upload; null while not known. */
  left: number | null;
  /** True when at least one platform and format is set up (so "nothing left" means ready to upload). */
  any: boolean;
}

export const useReadyCount = create<ReadyCountState>(() => ({ bookDir: null, left: null, any: false }));

/** Keep the count of the rail in step with a result worked out elsewhere (the Ready? tab, the Checklist). */
export function showReadyCount(bookDir: string, blocks: ReadyBlock[]): void {
  if (useStore.getState().project?.dir !== bookDir) return;
  useReadyCount.setState({ bookDir, left: thingsLeft(blocks), any: blocks.length > 0 });
}

/**
 * Works the count out again a little after the book changes: after a pause
 * in the changes, when a save finishes, when another screen is opened and
 * when a build ends. Never while a build runs, and never two at a time.
 */
export function useReadyWatcher(): void {
  const project = useStore((s) => s.project);
  const rev = useStore((s) => s.rev);
  const view = useStore((s) => s.view);
  const lastSaved = useSaving((s) => s.lastSaved);
  const building = useExportRun((s) => s.progress !== null);
  const running = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    if (!project) {
      useReadyCount.setState({ bookDir: null, left: null, any: false });
      return;
    }
    if (useReadyCount.getState().bookDir !== project.dir) useReadyCount.setState({ bookDir: project.dir, left: null, any: false });
  }, [project]);

  useEffect(() => {
    if (!project || building) return;
    const work = async (): Promise<void> => {
      if (running.current) {
        again.current = true;
        return;
      }
      running.current = true;
      try {
        const ctx = await useStore.getState().buildContext();
        if (ctx.project !== project) return;
        const { blocks } = await loadReadiness(ctx);
        showReadyCount(project.dir, blocks);
      } catch {
        // The count is a help: without it the rail shows no number, and the Ready? tab says what went wrong.
      } finally {
        running.current = false;
        if (again.current) {
          again.current = false;
          if (useStore.getState().project === project) void work();
        }
      }
    };
    const timer = window.setTimeout(() => void work(), 1200);
    return () => window.clearTimeout(timer);
  }, [project, rev, view, lastSaved, building]);
}
