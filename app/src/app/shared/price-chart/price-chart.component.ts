import { Component, computed, input } from '@angular/core';
import { NgxEchartsDirective } from 'ngx-echarts';
import type { EChartsCoreOption } from 'echarts/core';
import type { PricePointDto } from '@energy/shared-types';
import { formatDate, formatTime } from '../../core/vienna-time';

const SLOT_MS = 15 * 60_000;
const iso = (d: string | Date) => new Date(d).toISOString();
const label = (v: string | Date) => `${formatDate(v)} ${formatTime(v)}`;

@Component({
  selector: 'app-price-chart',
  imports: [NgxEchartsDirective],
  template: `<div echarts class="chart" [options]="options()" [autoResize]="true"></div>`,
  styles: `
    .chart {
      width: 100%;
      height: 360px;
    }
  `,
})
export class PriceChartComponent {
  readonly points = input.required<PricePointDto[]>();
  /** ISO range to shade (e.g. the cheapest window). */
  readonly highlight = input<{ startsAt: string; endsAt: string } | undefined>();

  protected readonly options = computed<EChartsCoreOption>(() => {
    const pts = this.points();
    // Categories are keyed by ISO instant (unique even on the autumn DST day); labels are formatted for display.
    const keys = pts.map((p) => iso(p.startsAt));
    const hl = this.highlight();
    let markArea: unknown;
    if (hl) {
      const s = keys.indexOf(iso(hl.startsAt));
      const e = keys.indexOf(iso(new Date(Date.parse(hl.endsAt) - SLOT_MS)));
      if (s >= 0 && e >= 0) {
        markArea = {
          silent: true,
          itemStyle: { color: 'rgba(46, 160, 67, 0.22)' },
          data: [[{ xAxis: keys[s] }, { xAxis: keys[e] }]],
        };
      }
    }
    return {
      grid: { left: 48, right: 16, top: 24, bottom: 40 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { label: { formatter: (p: { value: unknown }) => label(String(p.value)) } },
        formatter: (ps: { axisValue: string; value: number }[]) =>
          `${label(ps[0]!.axisValue)}<br/>${ps[0]!.value} ct/kWh incl. VAT`,
      },
      xAxis: {
        type: 'category',
        data: keys,
        axisLabel: {
          formatter: (v: string) => {
            const l = label(v);
            return l.endsWith('00:00') ? l.slice(0, 5) : l.slice(-5);
          },
          hideOverlap: true,
        },
      },
      yAxis: { type: 'value', name: 'ct/kWh', axisLabel: { formatter: '{value}' } },
      series: [
        {
          type: 'line',
          step: 'end',
          showSymbol: false,
          data: pts.map((p) => p.valueCtKwh),
          markArea,
        },
      ],
    };
  });
}
