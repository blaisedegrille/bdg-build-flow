import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer, { type Browser } from 'puppeteer-core';
import { AppConfig } from '../../config/app-config.js';

/**
 * Renders HTML to PDF with headless Chromium (ADR 0001, decision 10). One browser is shared
 * and started on first use. Pages get no network access: templates must inline everything
 * (fonts come from the system, images as data: URIs), so user text can never fetch a URL.
 */
@Injectable()
export class PdfRenderer implements OnModuleDestroy {
  private readonly logger = new Logger(PdfRenderer.name);
  private browser: Promise<Browser> | null = null;

  constructor(private readonly config: AppConfig) {}

  /** `footer`: Chromium footer template; `pageNumber`/`totalPages` classes are filled in. */
  async render(html: string, options: { footer?: string } = {}): Promise<Buffer> {
    const browser = await this.getBrowser();
    const page = await browser.newPage();
    try {
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        if (request.url().startsWith('data:')) void request.continue();
        else void request.abort('blockedbyclient');
      });
      await page.setContent(html, { waitUntil: 'load', timeout: 20_000 });
      const pdf = await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: options.footer !== undefined,
        headerTemplate: '<span></span>',
        footerTemplate: options.footer ?? '',
        timeout: 30_000,
      });
      return Buffer.from(pdf);
    } finally {
      await page.close().catch(() => undefined);
    }
  }

  private getBrowser(): Promise<Browser> {
    this.browser ??= puppeteer
      .launch({
        executablePath: this.config.env.CHROMIUM_PATH,
        headless: true,
        env: chromiumEnv(),
        // The container runs as an unprivileged user without user namespaces; the page has
        // no network and no JavaScript, which is what the sandbox would otherwise protect.
        args: [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--font-render-hinting=none',
        ],
      })
      .then((browser) => {
        browser.on('disconnected', () => {
          this.browser = null;
        });
        return browser;
      })
      .catch((error: unknown) => {
        this.browser = null;
        this.logger.error(`Chromium could not start: ${String(error)}`);
        throw new ServiceUnavailableException('PDF rendering is not available.');
      });
    return this.browser;
  }

  async onModuleDestroy(): Promise<void> {
    const browser = await this.browser?.catch(() => null);
    await browser?.close().catch(() => undefined);
  }
}

/**
 * Chromium writes to its home, config and cache folders at start-up and exits if it cannot
 * (`chrome_crashpad_handler: --database is required`). In the container the file system is
 * read-only except /tmp, so all three point into a folder under the temp directory.
 */
export function chromiumEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const home = join(tmpdir(), 'buildflow-chromium');
  mkdirSync(home, { recursive: true, mode: 0o700 });
  return {
    ...base,
    HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
  };
}
