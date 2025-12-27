# Mafia Game

A multiplayer Mafia game with real-time communication.

## Installation

```bash
npm install
```

## Running the Game

```bash
npm start
```

Then open your browser and navigate to `http://localhost:3000`

## How to Play

1. Create a group or join an existing group with a group ID
2. Wait for all players to join
3. The host starts the game
4. Roles are assigned randomly:
   - 20% Mafia
   - 10% Police
   - 10% Doctor
   - 60% Villagers

## Game Rules

### Night Phase:
1. **Mafia Turn**: Mafia members chat and select one person to kill
2. **Doctor Turn**: Doctors chat and select one person to save
3. **Police Turn**: Police chat and check if someone is mafia

### Day Phase:
- Results are shown (if someone died)
- All players discuss and vote to eliminate someone (3 minutes)
- Voted person is eliminated
- Check win conditions

## Win Conditions

- **Villagers/Police/Doctor win**: All mafia are eliminated
- **Mafia wins**: Mafia equals or outnumbers other players
