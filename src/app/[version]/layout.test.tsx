import VersionLayout from './layout';

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
}));

describe('version layout', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  it('rejects invalid version segments before rendering children', async () => {
    await expect(
      VersionLayout({
        children: <div>children</div>,
        modal: null,
        params: Promise.resolve({ version: 'favicon.ico' }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalled();
  });
});
