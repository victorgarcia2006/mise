'use client';
import { LivePanel } from '@/components/live-panel';
import { PageHead } from '@/components/ui';

export default function PanelPage() {
  return (
    <>
      <PageHead title="Panel" sub="Lo que pasa en el restaurante ahora mismo." />
      <LivePanel />
    </>
  );
}
