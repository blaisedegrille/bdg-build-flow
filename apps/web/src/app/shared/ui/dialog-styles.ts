/** Shared styles of the small reference-data dialogs. */
export const DIALOG_STYLES = `
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 4px 16px;
    padding-top: 8px;
  }
  .wide {
    grid-column: 1 / -1;
  }
  .note {
    margin: 0 0 12px;
    color: var(--mat-sys-on-surface-variant);
    font: var(--mat-sys-body-small);
  }
  .alert {
    padding: 12px 16px;
    border-radius: 8px;
    background: var(--mat-sys-error-container);
    color: var(--mat-sys-on-error-container);
  }
`;
