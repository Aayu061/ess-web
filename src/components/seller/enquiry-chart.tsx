'use client';

/* Enquiries by day, for 7 or 30 days. It is given days and counts only. */
import { useState } from 'react';
import { ChartLine } from 'lucide-react';
import { CouldNotLoad, Nothing, Panel } from '@/components/dash/cards';
import { LineChart } from '@/components/dash/line-chart';

export function EnquiryChartPanel({ days, enquiries }: { days?: string[]; enquiries?: number[] }) {
  const [range, setRange] = useState<7 | 30>(7);
  return (
    <Panel
      title="Enquiries for your ACs"
      span={8}
      action={
        days && (
          <div className="flex gap-2" role="group" aria-label="Days shown">
            {([7, 30] as const).map((n) => (
              <button key={n} type="button" className={range === n ? 'p-btn' : 'p-btn-quiet'} aria-pressed={range === n} onClick={() => setRange(n)}>
                {n} days
              </button>
            ))}
          </div>
        )
      }
    >
      {!days || !enquiries ? (
        <CouldNotLoad what="your enquiries by day" />
      ) : enquiries.some((n) => n > 0) ? (
        <LineChart label={`Enquiries by day, last ${range} days`} days={days.slice(-range)} series={[{ name: 'Enquiries', values: enquiries.slice(-range) }]} />
      ) : (
        <Nothing icon={<ChartLine size={20} />} title="No enquiries yet" text="The chart starts with your first enquiry." />
      )}
    </Panel>
  );
}
