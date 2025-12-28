# 🎭 Mafia Game Online - Free Multiplayer Social Deduction Game

**Play the Ultimate Mafia Game Online with Friends!**

Mafia Game Online is a thrilling free multiplayer social deduction game where players must use strategy, deception, and deduction to win. Perfect for parties, online gatherings, or casual gaming sessions with 5+ players.

## 🎮 What is Mafia Game?

Mafia (also known as Werewolf) is a classic party game where players are secretly assigned roles and must work together (or against each other) to achieve their objectives. Will the villagers find and eliminate the mafia, or will the mafia successfully eliminate all the villagers?

## ✨ Key Features

- **🌐 Online Multiplayer Mode**: Play remotely with friends anywhere in the world
- **🎮 Offline Mode**: Perfect for in-person gatherings with one "God" player managing the game
- **📱 Mobile Responsive**: Play seamlessly on desktop, tablet, or mobile devices
- **⚙️ Customizable Settings**: Adjust role distribution and timer settings
- **🎭 Multiple Roles**: Mafia, Doctor, Police, and Villagers
- **💬 Real-time Chat**: Built-in chat system for discussions and accusations
- **🔒 Private Rooms**: Create private games with unique room codes
- **🎲 Random Join**: Jump into any available public game
- **⏱️ Configurable Timers**: Set custom day and night phase durations

## 🚀 Installation

```bash
npm install
```

## Running the Game

```bash
npm start
```

Then open your browser and navigate to `http://localhost:3000`

## 🎯 Game Roles

### 🔴 Mafia
- **Goal**: Eliminate all villagers
- **Action**: Choose one player to eliminate each night
- **Win Condition**: Mafia equals or outnumbers villagers

### 🔵 Police (Detective)
- **Goal**: Find and help eliminate the mafia
- **Action**: Investigate one player each night to discover if they're mafia
- **Win Condition**: All mafia members are eliminated

### 🟢 Doctor
- **Goal**: Protect the innocent villagers
- **Action**: Choose one player to save from mafia attacks each night
- **Win Condition**: All mafia members are eliminated

### ⚪ Villager
- **Goal**: Identify and vote out the mafia
- **Action**: Participate in daytime voting
- **Win Condition**: All mafia members are eliminated

## 🎲 How to Play

### Setup (5+ Players Recommended)

1. **Create a Game Room**
   - One player creates a new game and receives a unique room code
   - Share the room code with friends

2. **Join the Game**
   - Other players enter the room code to join
   - Or use "Random Join" to find available public games

3. **Configure Game Settings** (Host Only)
   - Choose between percentage-based or fixed number role distribution
   - Set night action timer (30-300 seconds)
   - Set day voting timer (60-600 seconds)
   - Default: 20% Mafia, 10% Police, 10% Doctor, 60% Villagers

## Game Rules

### 🌙 Night Phase:
1. **Mafia Turn**: Mafia members select one person to eliminate
2. **Doctor Turn**: Doctor selects one person to save
3. **Police Turn**: Police investigates if someone is mafia

### ☀️ Day Phase:
- Results are shown (if someone was eliminated)
- All players discuss and vote to eliminate someone
- Voted person is eliminated and their role is revealed
- Check win conditions

## 🏆 Win Conditions

- **Villagers/Police/Doctor win**: All mafia are eliminated
- **Mafia wins**: Mafia equals or outnumbers other players

## 🎮 Game Modes

### Online Mode 🌐
- Each player uses their own device
- Players receive their role privately
- Perfect for remote gaming sessions

### Offline Mode 🎯
- Single device for all players
- One "God" player manages all night actions
- Perfect for in-person parties

## 📱 Compatible Devices

- ✅ Desktop (Windows, Mac, Linux)
- ✅ Mobile (iOS, Android)
- ✅ Tablet (iPad, Android tablets)
- ✅ All modern web browsers (Chrome, Firefox, Safari, Edge)

## 🔧 Technical Stack

- **Backend**: Node.js, Express, Socket.io
- **Frontend**: Vanilla JavaScript, HTML5, CSS3
- **Real-time**: WebSocket connections
- **Responsive**: Mobile-first design

## 🎯 Perfect For

- 👥 Party Games (5-20 players)
- 🎓 Team Building Events
- 🏠 Family Gatherings
- 💼 Corporate Ice Breakers
- 🎮 Online Gaming Sessions

## 📊 Recommended Player Counts

- **5-7 Players**: Fast-paced, intense games (1-2 Mafia)
- **8-12 Players**: Balanced gameplay (2-3 Mafia)
- **13-20 Players**: Epic battles (3-5 Mafia)

---

**Keywords**: mafia game online, multiplayer mafia game, social deduction game, online party game, werewolf game, free browser game, detective game online

**Made with ❤️ for the gaming community**

