import { BrowserWindow, dialog, ipcMain } from 'electron';
import { writeFile } from 'node:fs/promises';
import { tMain } from '../i18n';

export function registerExportHandlers(getWin: () => BrowserWindow | null): void {
  ipcMain.handle(
    'export:pdf',
    async (
      evt,
      defaultName: string,
      options?: { landscape?: boolean; svgMarkup?: string }
    ) => {
      const win = BrowserWindow.fromWebContents(evt.sender) ?? getWin();
      if (!win) return null;

      const res = await dialog.showSaveDialog(win, {
        title: tMain('dialog.exportPdfTitle'),
        defaultPath: defaultName.endsWith('.pdf') ? defaultName : `${defaultName}.pdf`,
        filters: [{ name: tMain('dialog.filterPdf'), extensions: ['pdf'] }]
      });
      if (res.canceled || !res.filePath) return null;

      if (options?.svgMarkup) {
        const printWin = new BrowserWindow({
          width: 1400,
          height: 980,
          show: false,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false
          }
        });

        try {
          const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4 ${options.landscape !== false ? 'landscape' : 'portrait'}; margin: 8mm; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #ffffff;
  }
  svg {
    max-width: 100%;
    max-height: 96vh;
    width: auto;
    height: auto;
    display: block;
  }
</style>
</head>
<body>${options.svgMarkup}</body>
</html>`;
          await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
          const pdfBuffer = await printWin.webContents.printToPDF({
            printBackground: true,
            landscape: options.landscape ?? true,
            pageSize: 'A4'
          });
          await writeFile(res.filePath, pdfBuffer);
          return res.filePath;
        } finally {
          if (!printWin.isDestroyed()) {
            printWin.destroy();
          }
        }
      }

      const pdfBuffer = await win.webContents.printToPDF({
        printBackground: true,
        landscape: options?.landscape ?? true,
        pageSize: 'A4'
      });
      await writeFile(res.filePath, pdfBuffer);
      return res.filePath;
    }
  );
}
