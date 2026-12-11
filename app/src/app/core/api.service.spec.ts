import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ApiService } from './api.service';

describe('ApiService (manuals)', () => {
  let api: ApiService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('imports into a new or an existing appliance', () => {
    const body = { fileKey: 'local:x.pdf', filename: 'm.pdf' };
    api.importManual(body).subscribe();
    expect(http.expectOne({ method: 'POST', url: '/api/appliances/import' }).request.body).toEqual(
      body,
    );
    api.importManual(body, 'a1').subscribe();
    http.expectOne({ method: 'POST', url: '/api/appliances/a1/manuals' });
  });

  it('loads programs, costs (with date) and links', () => {
    api.features().subscribe();
    http.expectOne('/api/features');
    api.programs('a1').subscribe();
    http.expectOne('/api/appliances/a1/programs');
    api.programCosts('a1', '2026-12-03').subscribe();
    http.expectOne('/api/appliances/a1/programs/costs?date=2026-12-03');
    api.updateProgram('a1', 'p1', { energyKwh: 0.9 }).subscribe();
    expect(
      http.expectOne({ method: 'PATCH', url: '/api/appliances/a1/programs/p1' }).request.body,
    ).toEqual({
      energyKwh: 0.9,
    });
    api.selectProgram('a1', 'p1').subscribe();
    http.expectOne({ method: 'POST', url: '/api/appliances/a1/programs/p1/select' });
    api.manualLink('d1').subscribe();
    http.expectOne('/api/manuals/d1/link');
    api.manuals('a1').subscribe();
    http.expectOne('/api/appliances/a1/manuals');
  });

  it('uploads a file as multipart in local mode', () => {
    const file = new File(['%PDF'], 'm.pdf', { type: 'application/pdf' });
    api.localUpload(file).subscribe();
    const req = http.expectOne({ method: 'POST', url: '/api/manuals/local-upload' });
    expect((req.request.body as FormData).get('file')).toBeInstanceOf(File);
  });
});
