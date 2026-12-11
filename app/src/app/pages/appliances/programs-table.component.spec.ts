import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { ApplianceDto, ApplianceProgramDto, ProgramCostDto } from '@energy/shared-types';
import { ApiService } from '../../core/api.service';
import { ProgramsTableComponent } from './programs-table.component';

const appliance: ApplianceDto = {
  id: 'a1',
  name: 'DW-450',
  durationMin: 225,
  powerKw: 0.227,
  earliestStart: '18:00',
  latestEnd: '07:00',
  selectedProgramId: 'eco',
  cyclesPerWeek: 4,
  hasManual: true,
};
const programs: ApplianceProgramDto[] = [
  {
    id: 'eco',
    name: 'Eco 50°',
    energyKwh: 0.85,
    durationMin: 220,
    sourcePages: [3],
    quote: '',
    origin: 'EXTRACTED',
    complete: true,
  },
  {
    id: 'int',
    name: 'Intensive 70°',
    energyKwh: null,
    durationMin: 170,
    sourcePages: [3],
    quote: '',
    origin: 'EXTRACTED',
    complete: false,
  },
];
const costs: ProgramCostDto[] = [
  {
    programId: 'eco',
    nowCt: 21,
    cheapest: {
      startsAt: '2026-12-03T01:15:00.000Z',
      endsAt: '2026-12-03T05:00:00.000Z',
      avgCtKwh: 10,
      estimatedCostCt: 9,
    },
    monthlyCt: 117,
    basisDays: 12,
  },
  { programId: 'int', nowCt: null, cheapest: null, monthlyCt: null, basisDays: 0 },
];

describe('ProgramsTableComponent', () => {
  const api = { updateProgram: vi.fn(), selectProgram: vi.fn(), manualLink: vi.fn() };

  function create(readonly: boolean) {
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
    const f = TestBed.createComponent(ProgramsTableComponent);
    f.componentRef.setInput('appliance', appliance);
    f.componentRef.setInput('programs', programs);
    f.componentRef.setInput('costs', costs);
    f.componentRef.setInput('readonly', readonly);
    f.componentRef.setInput('documentId', 'd1');
    f.componentRef.setInput('standbyW', 0.5);
    f.detectChanges();
    return f;
  }
  const el = (f: { nativeElement: HTMLElement }) => f.nativeElement as HTMLElement;
  beforeEach(() => Object.values(api).forEach((m) => m.mockReset()));

  it('shows values, sources, costs and the assumption', () => {
    const f = create(true);
    const rows = el(f).querySelectorAll('[data-test="program-row"]');
    expect(rows).toHaveLength(2);
    const eco = rows[0].textContent!;
    expect(eco).toContain('Eco 50°');
    expect(eco).toContain('0.85');
    expect(eco).toContain('3h 40');
    expect(eco).toContain('p.3');
    expect(eco).toContain('€0.21');
    expect(eco).toContain('€0.09');
    expect(eco).toContain('02:15'); // Vienna time of the cheapest start
    expect(eco).toContain('€1.17');
    expect(eco).toContain('based on 12 days');
    expect(rows[1].textContent).toContain('not found in manual');
    expect(el(f).textContent).toContain('Assumes even consumption over the run');
    expect(el(f).textContent).toContain('Standby 0.5 W');
  });

  it('hides inputs when readonly', () => {
    const f = create(true);
    expect(el(f).querySelector('input[data-test="kwh-input"]')).toBeNull();
    expect(el(f).querySelector('input[type="radio"]')).toBeNull();
  });

  it('saves an edited kWh value', () => {
    api.updateProgram.mockReturnValue(of({ ...programs[0], energyKwh: 0.9, origin: 'USER' }));
    const f = create(false);
    const changed = vi.fn();
    f.componentInstance.changed.subscribe(changed);
    const input = el(f).querySelector('input[data-test="kwh-input"]') as HTMLInputElement;
    input.value = '0.9';
    input.dispatchEvent(new Event('change'));
    expect(api.updateProgram).toHaveBeenCalledWith('a1', 'eco', { energyKwh: 0.9 });
    expect(changed).toHaveBeenCalled();
  });

  it('selects a program', () => {
    api.selectProgram.mockReturnValue(of(appliance));
    const f = create(false);
    const radio = el(f).querySelectorAll('input[type="radio"]')[0] as HTMLInputElement;
    radio.dispatchEvent(new Event('change'));
    expect(api.selectProgram).toHaveBeenCalledWith('a1', 'eco');
  });

  it('opens the manual at the cited page', () => {
    api.manualLink.mockReturnValue(of({ url: '/api/manuals/files/x?token=t' }));
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const f = create(true);
    (el(f).querySelector('[data-test="page-link"]') as HTMLElement).click();
    expect(open).toHaveBeenCalledWith('/api/manuals/files/x?token=t#page=3', '_blank', 'noopener');
    open.mockRestore();
  });
});
