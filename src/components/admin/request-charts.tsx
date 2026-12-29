'use client';

/* Requests by day and what customers ask for: one 7 or 30 days choice for both. */
import { useState } from 'react';
import { ChartLine, PieChart } from 'lucide-react';
import { Nothing, Panel } from '@/components/dash/cards';
import { Donut } from '@/components/dash/donut';
import { LineChart } from '@/components/dash/line-chart';
import type { AdminInsights } from '@/lib/admin/types';

export function RequestChartPanels({ days, requests, kinds }: Pick<AdminInsights, 'days' | 'requests' | 'kinds'>) {
  const [range, setRange] = useState<7 | 30>(7);
  const picked = range === 7 ? kinds.week : kinds.month;
  const parts = [
    { label: 'Service', value: picked.service },
    { label: 'New AC', value: picked.newAc },
    { label: 'AMC', value: picked.amc },
    { label: 'Message', value: picked.message },
  ];
  const anyDay = [...requests.service, ...requests.newAc].some((n) => n > 0);

  return (
    <>
      <Panel
        title="Requests by day"
        span={8}
        action={
          <div className="flex gap-2" role="group" aria-label="Days shown">
            {([7, 30] as const).map((n) => (
              <button key={n} type="button" className={range === n ? 'p-btn' : 'p-btn-quiet'} aria-pressed={range === n} onClick={() => setRange(n)}>
                {n} days
              </button>
            ))}
          </div>
        }
      >
        {anyDay ? (
          <LineChart
            label={`Requests by day, last ${range} days`}
            days={days.slice(-range)}
            series={[
              { name: 'Service', values: requests.service.slice(-range) },
              { name: 'New AC', values: requests.newAc.slice(-range) },
            ]}
          />
        ) : (
          <Nothing icon={<ChartLine size={20} />} title="No requests yet" text="Service and new AC requests show here by day." />
        )}
      </Panel>
      <Panel title="What customers ask for" span={4}>
        {parts.some((p) => p.value > 0) ? (
          <>
            <Donut parts={parts} centre={`in ${range} days`} />
            <p className="p-muted">One request can count in two kinds.</p>
          </>
        ) : (
          <Nothing icon={<PieChart size={20} />} title="Nothing to show yet" text="Fills in from real requests." />
        )}
      </Panel>
    </>
  );
}
