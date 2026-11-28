import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Dialog from './Dialog';
import ConfirmDialog from '../modals/ConfirmDialog';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>เปิด</button>
      {open && (
        <Dialog labelledBy="t" onClose={() => setOpen(false)}>
          <h2 id="t">หัวข้อ</h2>
          <button>ก</button>
          <button>ข</button>
        </Dialog>
      )}
    </>
  );
}

describe('Dialog', () => {
  test('moves focus in, closes on Esc and gives focus back to the opener', () => {
    render(<Harness />);
    const opener = screen.getByText('เปิด');
    opener.focus();
    fireEvent.click(opener);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('ก')).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  test('Tab wraps from the last control back to the first', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('เปิด'));
    screen.getByText('ข').focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByText('ก')).toHaveFocus();
  });
});

describe('ConfirmDialog', () => {
  test('Esc answers no, the confirm button answers yes', () => {
    const onAnswer = jest.fn();
    render(<ConfirmDialog dialog={{ message: 'ลบจริงไหม', confirmLabel: 'ลบเลย' }} onAnswer={onAnswer} />);
    expect(screen.getByText('ลบจริงไหม')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onAnswer).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByText('ลบเลย'));
    expect(onAnswer).toHaveBeenLastCalledWith(true);
  });
});
