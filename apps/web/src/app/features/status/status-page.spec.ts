import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { HealthStatus } from '@buildflow/contracts';
import { StatusPage } from './status-page';

describe('StatusPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [StatusPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(respond: (url: string) => void): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(StatusPage);
    await fixture.whenStable();
    respond('/api/v1/health');
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows API and database status from GET /api/v1/health', async () => {
    const body: HealthStatus = { status: 'ok', version: '0.1.0', checks: { database: 'up' } };
    const el = await render((url) => http.expectOne(url).flush(body));
    const values = [...el.querySelectorAll('dd')].map((d) => d.textContent?.trim());
    expect(values).toEqual(['ok', 'up', '0.1.0']);
  });

  it('shows a degraded database reported with HTTP 503', async () => {
    const body: HealthStatus = {
      status: 'degraded',
      version: '0.1.0',
      checks: { database: 'down' },
    };
    const el = await render((url) =>
      http.expectOne(url).flush(body, { status: 503, statusText: 'Service Unavailable' }),
    );
    expect(el.querySelectorAll('dd')[1]?.textContent?.trim()).toBe('down');
  });

  it('says so when the API cannot be reached', async () => {
    const el = await render((url) => http.expectOne(url).error(new ProgressEvent('error')));
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('cannot be reached');
  });
});
