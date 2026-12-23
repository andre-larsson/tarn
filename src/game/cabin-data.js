// The cabin, as plain numbers: shared by the offline path tracer, which paints
// the backgrounds, and by the game, which only knows floors, walls and depths.
// Metres. +X east, +Y up, +Z north. Room: 7 x 5, 2.5 high.
export const ROOM = { x: 3.5, z: 2.5, h: 2.5 };

export const CAMS = [
  // From the corner by the door, looking at the bed, the stove and the table.
  { x: 3.15, y: 2.12, z: 2.15, yaw: 2690, pitch: 300 },
  // From above the stove, looking at the door and the workbench.
  { x: -2.3, y: 2.2, z: -2.25, yaw: 505, pitch: 300 },
];
// Which camera shows a spot on the floor. The line between them has some slack.
export const camFor = (x, z, now) => { const s = x + z * 1.1; return now === 0 ? (s > 0.45 ? 1 : 0) : (s < 0.2 ? 0 : 1); };

// Furniture that a person can stand behind: footprint boxes, also the collision.
export const SOLID = {
  bed: [-3.45, 0.1, -2.35, 2.2], stove: [-3.4, -2.4, -2.55, -1.55], table: [-1.1, -2.4, 0.5, -1.55],
  chair: [-0.55, -1.42, -0.1, -0.98], bench: [0.2, 1.85, 2.3, 2.45], box: [2.65, -2.4, 3.4, -1.7],
};
export const SPOTS = [
  { id: 'log', x: -0.75, z: -1.2, text: 'Read the logbook' }, { id: 'tackle', x: 1.25, z: 1.5, text: 'Open the tackle box' },
  { id: 'bed', x: -2.0, z: 1.1, text: 'Lie down' }, { id: 'photo', x: -0.7, z: 1.95, text: 'Look at the photograph' },
  { id: 'stove', x: -2.2, z: -1.7, text: 'Warm your hands' }, { id: 'window', x: 0.35, z: -1.2, text: 'Look out' },
  { id: 'door', x: 3.0, z: 0, text: 'Go outside' },
  { id: 'feast', x: 0.1, z: 0.15, text: 'Lay the table', when: (sim) => !!sim.log.berta },      // where the long table will stand
];
