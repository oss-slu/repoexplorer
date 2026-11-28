import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(process.cwd(), 'css/main.css'), 'utf-8');
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');

function mediaBlock(maxWidth: number): string {
    const start = css.indexOf(`@media (max-width: ${maxWidth}px)`);
    if (start === -1) return '';

    let depth = 0;
    for (let i = css.indexOf('{', start); i < css.length; i++) {
        if (css[i] === '{') depth++;
        if (css[i] === '}') {
            depth--;
            if (depth === 0) return css.slice(start, i + 1);
        }
    }
    return '';
}

describe('responsive styling', () => {
    it('sets the viewport so media queries apply on mobile', () => {
        expect(html).toMatch(/name="viewport"[^>]*width=device-width/);
    });

    it('defines a breakpoint for each screen size range', () => {
        expect(mediaBlock(1100)).not.toBe('');
        expect(mediaBlock(768)).not.toBe('');
        expect(mediaBlock(480)).not.toBe('');
    });

    it('collapses the two-column dashboard grids on small desktop and tablet', () => {
        const tablet = mediaBlock(1100);

        expect(tablet).toMatch(
            /\.dashboard-top-row[^{]*\{[^}]*grid-template-columns:\s*1fr/,
        );
        expect(tablet).toMatch(
            /\.dashboard-chart-grid\s*\{[^}]*grid-template-columns:\s*1fr/,
        );
    });

    it('stacks the sidebar above the content on large phones', () => {
        const phone = mediaBlock(768);

        expect(phone).toMatch(/\.page-body\s*\{[^}]*flex-direction:\s*column/);
        expect(phone).toMatch(/\.sidebar[^{]*\{[^}]*width:\s*100%/);
        expect(phone).toMatch(
            /\.dashboard-summary-grid\s*\{[^}]*grid-template-columns:\s*1fr/,
        );
        expect(phone).toMatch(/\.nav-bar\s*\{[^}]*flex-wrap:\s*wrap/);
    });

    it('reduces spacing and nav sizing on small phones', () => {
        const small = mediaBlock(480);

        expect(small).toMatch(/\.container\s*\{[^}]*padding:\s*12px/);
        expect(small).toMatch(/\.nav-bar\.pills \.nav-item\s*\{[^}]*font-size/);
        expect(small).toMatch(/\.data-block-icon svg\s*\{[^}]*width:\s*32px/);
    });
});
