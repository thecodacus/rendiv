import React from 'react';
import './edit-room.css';

export type Room = 'shots' | 'edit';

/** The switch between the two rooms, in the middle of the top bar. */
export const Rooms: React.FC<{ room: Room; onChange: (room: Room) => void }> = ({ room, onChange }) => (
  <div className="er-rooms" role="group" aria-label="Room">
    <button type="button" aria-pressed={room === 'shots'} onClick={() => onChange('shots')}>Shots</button>
    <button type="button" aria-pressed={room === 'edit'} onClick={() => onChange('edit')}>Edit</button>
  </div>
);
