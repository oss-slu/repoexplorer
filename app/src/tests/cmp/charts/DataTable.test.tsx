import { render, screen, within, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DataTable from '../../../cmp/charts/DataTable';

describe('DataTable', () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it('renders the title', () => {
        render(<DataTable title="University Repositories" />);
        expect(screen.getByText('University Repositories')).toBeInTheDocument();
    });

    it('fetches and displays tabular data', async () => {
        const mockData = [
            { name: 'Saint Louis University', value: 275 },
            { name: 'University of California, Santa Cruz', value: 150 },
        ];

        globalThis.fetch = vi.fn(() =>
            Promise.resolve({
                ok: true,
                json: () => Promise.resolve({ reposPerUniversity: mockData }),
            } as Response),
        );

        render(
            <DataTable
                title="Universities"
                endpoint="overview/reposPerUniversity"
            />,
        );

        expect(
            await screen.findByRole('columnheader', { name: 'University' }),
        ).toBeInTheDocument();
        expect(
            await screen.findByRole('columnheader', { name: 'Count' }),
        ).toBeInTheDocument();

        const sluRow = await screen.findByRole('row', {
            name: 'Saint Louis University 275',
        });
        const ucscRow = await screen.findByRole('row', {
            name: 'University of California, Santa Cruz 150',
        });
        const sluCountCell = within(sluRow).getByRole('cell', { name: '275' });
        const universityCell = within(sluRow).getByRole('cell', {
            name: 'Saint Louis University',
        });
        expect(sluCountCell).toBeInTheDocument();
        expect(
            within(ucscRow).getByRole('cell', { name: '150' }),
        ).toBeInTheDocument();

        expect(sluCountCell).toHaveClass(
            'data-table__cell',
            'data-table__cell--count'
        );
        expect(universityCell).toHaveClass('data-table__cell');
        expect(universityCell).not.toHaveClass('data-table__cell--count');
    });

    it('renders an error massage on fetch failure', async () => {
        globalThis.fetch = vi.fn(() =>
            Promise.resolve({
                ok: false,
                status: 500,
            } as Response),
        );

        render(<DataTable title="Universities" endpoint="universities" />);
        expect(
            await screen.findByText(/Failed to load Universities:/),
        ).toBeInTheDocument();
    });

    it('shows full repository count when only first page loaded', async () => {
        const firstPage = Array.from({ length: 500 }, (_, index) => ({
            fullName: `Repository ${index + 1}`,
        }));

        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = new URL(String(input), 'http://localhost');

            if (url.pathname.endsWith('/count')) {
                return {
                    ok: true,
                    json: async () => ({ totalCount: 129101 }),
                } as Response;
            }

            return {
                ok: true,
                json: async () => firstPage,
            } as Response;
        }) as typeof fetch;

        render(
            <DataTable
                title="Browse Repositories"
                endpoint="overview/repositories"
                scrollable
                showRowMessage
            />,
        );

        expect(await screen.findByText(/of 129101/)).toBeInTheDocument();
        expect(screen.getByText('Repository 500')).toBeInTheDocument();
    });

    it('shows full security scorecard count when only first page loaded', async () => {
        const firstPage = Array.from({ length: 500 }, (_, index) => ({
                htmlUrl: `https://github.com/example/repo-${index + 1}`,
                totalScore: 8,
        }));

        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = new URL(String(input), 'http://localhost');

            if (url.pathname.endsWith('/count')) {
                return {
                    ok: true,
                    json: async () => ({ totalCount: 501 }),
                } as Response;
            }

            return {
                ok: true,
                json: async () => ({
                    securityScorecardByRepo: firstPage,
                }),
            } as Response;
        }) as typeof fetch;

        render(
            <DataTable
                title="Security scorecard"
                endpoint="security/securityScorecardByRepo"
                scrollable
                showRowMessage
            />,
        );

        expect(await screen.findByText(/of 501/)).toBeInTheDocument();
        expect(await screen.findByText('https://github.com/example/repo-500')).toBeInTheDocument();
    });

    it('shows full organization count when only first page loaded', async () => {
        const firstPage = Array.from({ length: 500 }, (_, index) => ({
            login: `org-${index + 1}`,
        }));

        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = new URL(String(input), 'http://localhost');

            if (url.pathname.endsWith('/count')) {
                return {
                    ok: true,
                    json: async () => ({ totalCount: 18801 }),
                } as Response;
            }

            return {
                ok: true,
                json: async () => firstPage,
            } as Response;
        });

        globalThis.fetch = fetchMock as typeof fetch;

        render(
            <DataTable
                title="Browse Organizations"
                endpoint="organization/organizations"
                filters={{ university: ['Biohub'] }}
                scrollable
                showRowMessage
            />,
        );

        expect(await screen.findByText(/of 18801/)).toBeInTheDocument();
        expect(screen.getByText('org-500')).toBeInTheDocument();

        const requested = fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://localhost'));
        const pageUrl = requested.find((url) => url.pathname.endsWith('/organization/organizations'));
        const countUrl = requested.find((url) => url.pathname.endsWith('/organization/organizations/count'));

        expect(pageUrl?.searchParams.get('limit')).toBe('500');
        expect(pageUrl?.searchParams.get('offset')).toBe('0');
        expect(pageUrl?.searchParams.get('university')).toBe('Biohub');
        expect(countUrl?.searchParams.get('university')).toBe('Biohub');
        expect(countUrl?.searchParams.has('limit')).toBe(false);
    });

    it.each([
        {
            tableName: 'Browse Repositories',
            endpoint: 'overview/repositories',
            isSecurity: false,
            firstRow: 'Repository 1',
            nextRow: 'Repository 501',
        },
        {
            tableName: 'Security scorecard',
            endpoint: 'security/securityScorecardByRepo',
            isSecurity: true,
            firstRow: 'https://github.com/example/repo-1',
            nextRow: 'https://github.com/example/repo-501',
        },
        {
            tableName: 'Browse Organizations',
            endpoint: 'organization/organizations',
            isSecurity: false,
            firstRow: 'Repository 1',
            nextRow: 'Repository 501',
        }
    ])
    ('loads next 500 rows on $tableName when scrolling near bottom', 
        async ({ tableName, endpoint, isSecurity, firstRow, nextRow }) => {
            const makeRows = (start: number, count: number) =>
                Array.from({ length: count }, (_, index) => {
                    const id = start + index;
                    
                    return isSecurity
                        ? {
                            htmlUrl: `https://github.com/example/repo-${id}`,
                            totalScore: 8,      
                        }
                        : { fullName: `Repository ${id}` };
                });

        const firstPage = makeRows(1, 500);
        const secondPage = makeRows(501, 1);

        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = new URL(String(input), 'http://localhost');

            if (url.pathname.endsWith('/count')) {
                return {
                    ok: true,
                    json: async () => ({ totalCount: 501 }),
                } as Response;
            }

            const rows =
                url.searchParams.get('offset') === '0' ? firstPage: secondPage;

            return {
                ok: true,
                json: async () => isSecurity ? { securityScorecardByRepo: rows } : rows,
            } as Response;
        });

        globalThis.fetch = fetchMock as typeof fetch;

        const originalClientHeight = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            'clientHeight',
        );

        const originalScrollHeight = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            'scrollHeight',
        );

        Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
            configurable: true,
            value: 500,
        });

        Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
            configurable: true,
            value: 2000,
        });

        try {
            render(
                <DataTable
                    title={tableName}
                    endpoint={endpoint}
                    scrollable
                    showRowMessage={false}
                />,
            );
            expect(await screen.findByText(firstRow)).toBeInTheDocument();

            const container = screen.getByRole('table').parentElement!;
            container.scrollTop = 1600;
            fireEvent.scroll(container);

            expect(
                await screen.findByText(nextRow),
            ).toBeInTheDocument();

            const requestedUrls = fetchMock.mock.calls
                .map(([input]) => new URL(String(input), 'http://localhost'))
                .filter((url) => !url.pathname.endsWith('/count'));

            expect(requestedUrls).toHaveLength(2);
            expect(requestedUrls[0].searchParams.get('limit')).toBe('500');
            expect(requestedUrls[0].searchParams.get('offset')).toBe('0');
            expect(requestedUrls[1].searchParams.get('limit')).toBe('500');
            expect(requestedUrls[1].searchParams.get('offset')).toBe('500');
        } finally {
            if(originalClientHeight) {
                Object.defineProperty(
                    HTMLElement.prototype,
                    'clientHeight',
                    originalClientHeight,
                );
            } else {
                Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
            }

            if (originalScrollHeight) {
                Object.defineProperty(
                    HTMLElement.prototype,
                    'scrollHeight',
                    originalScrollHeight,
                );
            } else {
                Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight');
            }
        }
    });
    
});
