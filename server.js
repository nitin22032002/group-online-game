const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

app.use(express.static(path.join(__dirname, 'public')));

// Store game groups
const groups = new Map();

// Generate random group ID
function generateGroupId() {
  return Math.random().toString(36).substr(2, 6).toUpperCase();
}

// Assign roles based on percentages
function assignRoles(playerCount) {
  const mafiaCount = Math.ceil(playerCount * 0.2);
  const policeCount = Math.ceil(playerCount * 0.1);
  const doctorCount = Math.ceil(playerCount * 0.1);
  const villagerCount = playerCount - mafiaCount - policeCount - doctorCount;

  const roles = [
    ...Array(mafiaCount).fill('mafia'),
    ...Array(policeCount).fill('police'),
    ...Array(doctorCount).fill('doctor'),
    ...Array(villagerCount).fill('villager')
  ];

  // Shuffle roles
  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }

  return roles;
}

io.on('connection', (socket) => {
  console.log('New client connected:', socket.id);

  // Create a new group
  socket.on('createGroup', (playerName) => {
    const groupId = generateGroupId();
    const group = {
      id: groupId,
      host: socket.id,
      players: [{
        id: socket.id,
        name: playerName,
        role: null,
        isAlive: true
      }],
      gameStarted: false,
      phase: 'waiting', // waiting, night-mafia, night-doctor, night-police, day-discussion, day-voting
      nightActions: {
        mafiaTarget: null,
        doctorTarget: null,
        policeCheck: null,
        policeResult: null
      },
      votes: new Map(),
      votesFinished: new Set(), // Track who has finished voting
      turnStartTime: null,
      chatHistory: []
    };

    groups.set(groupId, group);
    socket.join(groupId);
    socket.emit('groupCreated', { groupId, playerName });
    io.to(groupId).emit('playersUpdate', group.players);
  });

  // Join a random group
  socket.on('joinRandomGroup', (playerName) => {
    // Check if player is already in a group
    let alreadyInGroup = false;
    groups.forEach((group, gid) => {
      if (group.players.find(p => p.id === socket.id)) {
        alreadyInGroup = true;
      }
    });
    
    if (alreadyInGroup) {
      socket.emit('error', 'You are already in a group');
      return;
    }
    
    // Find a group that hasn't started yet
    let foundGroup = null;
    
    for (const [groupId, group] of groups.entries()) {
      if (!group.gameStarted && group.players.length < 20) {
        foundGroup = { id: groupId, group };
        break;
      }
    }
    
    if (!foundGroup) {
      socket.emit('error', 'No available games found. Please create a new group.');
      return;
    }
    
    // Add player to group
    foundGroup.group.players.push({
      id: socket.id,
      name: playerName,
      role: null,
      isAlive: true
    });

    socket.join(foundGroup.id);
    socket.emit('groupJoined', { groupId: foundGroup.id, playerName });
    io.to(foundGroup.id).emit('playersUpdate', foundGroup.group.players);
  });

  // Join a group
  socket.on('joinGroup', ({ groupId, playerName }) => {
    const group = groups.get(groupId);
    
    if (!group) {
      socket.emit('error', 'Group not found');
      return;
    }

    if (group.gameStarted) {
      socket.emit('error', 'Game already started');
      return;
    }

    const playerExists = group.players.find(p => p.id === socket.id);
    if (!playerExists) {
      group.players.push({
        id: socket.id,
        name: playerName,
        role: null,
        isAlive: true
      });
    }

    socket.join(groupId);
    socket.emit('groupJoined', { groupId, playerName });
    io.to(groupId).emit('playersUpdate', group.players);
  });

  // Start game
  socket.on('startGame', (groupId) => {
    const group = groups.get(groupId);
    
    if (!group || group.host !== socket.id) {
      socket.emit('error', 'Only host can start the game');
      return;
    }

    if (group.players.length < 5) {
      socket.emit('error', 'Need at least 5 players to start');
      return;
    }

    const roles = assignRoles(group.players.length);
    group.players.forEach((player, index) => {
      player.role = roles[index];
    });

    group.gameStarted = true;
    group.phase = 'night-mafia';
    group.turnStartTime = Date.now();

    // Send role to each player privately
    group.players.forEach(player => {
      io.to(player.id).emit('roleAssigned', {
        role: player.role,
        isAlive: player.isAlive,
        players: group.players.map(p => ({ id: p.id, name: p.name, isAlive: p.isAlive }))
      });
    });

    io.to(groupId).emit('gameStarted');
    startNightPhase(group);
  });

  // Night actions
  socket.on('mafiaKill', ({ groupId, targetId }) => {
    const group = groups.get(groupId);
    if (!group || group.phase !== 'night-mafia') return;

    const player = group.players.find(p => p.id === socket.id);
    if (player && player.role === 'mafia' && player.isAlive) {
      const target = group.players.find(p => p.id === targetId);
      group.nightActions.mafiaTarget = targetId;
      
      // Notify all alive mafia members
      const mafiaPlayers = group.players.filter(p => p.role === 'mafia' && p.isAlive);
      mafiaPlayers.forEach(m => {
        io.to(m.id).emit('mafiaTargetSelected', targetId);
      });
    }
  });

  socket.on('doctorSave', ({ groupId, targetId }) => {
    const group = groups.get(groupId);
    if (!group || group.phase !== 'night-doctor') return;

    const player = group.players.find(p => p.id === socket.id);
    if (player && player.role === 'doctor' && player.isAlive) {
      const target = group.players.find(p => p.id === targetId);
      group.nightActions.doctorTarget = targetId;
      
      // Notify all alive doctors
      const doctors = group.players.filter(p => p.role === 'doctor' && p.isAlive);
      doctors.forEach(d => {
        io.to(d.id).emit('doctorTargetSelected', targetId);
      });
    }
  });

  socket.on('policeCheck', ({ groupId, targetId }) => {
    const group = groups.get(groupId);
    if (!group || group.phase !== 'night-police') return;

    const player = group.players.find(p => p.id === socket.id);
    if (player && player.role === 'police' && player.isAlive) {
      const target = group.players.find(p => p.id === targetId);
      const isMafia = target && target.role === 'mafia';
      
      group.nightActions.policeCheck = targetId;
      group.nightActions.policeResult = isMafia;

      // Notify all alive police members about the selection (not the result yet)
      const police = group.players.filter(p => p.role === 'police' && p.isAlive);
      police.forEach(p => {
        io.to(p.id).emit('policeTargetSelected', targetId);
      });
    }
  });

  socket.on('confirmNightAction', ({ groupId }) => {
    const group = groups.get(groupId);
    if (!group) return;

    const player = group.players.find(p => p.id === socket.id);
    if (!player || !player.isAlive) return;

    // Send system message when action is confirmed
    if (group.phase === 'night-mafia' && player.role === 'mafia') {
      const target = group.players.find(p => p.id === group.nightActions.mafiaTarget);
      const mafiaPlayers = group.players.filter(p => p.role === 'mafia' && p.isAlive);
      mafiaPlayers.forEach(m => {
        io.to(m.id).emit('systemMessage', `Mafia confirmed target: ${target ? target.name : 'Unknown'}`);
      });
    } else if (group.phase === 'night-doctor' && player.role === 'doctor') {
      const target = group.players.find(p => p.id === group.nightActions.doctorTarget);
      const doctors = group.players.filter(p => p.role === 'doctor' && p.isAlive);
      doctors.forEach(d => {
        io.to(d.id).emit('systemMessage', `Doctor confirmed save: ${target ? target.name : 'Unknown'}`);
      });
    } else if (group.phase === 'night-police' && player.role === 'police') {
      const target = group.players.find(p => p.id === group.nightActions.policeCheck);
      const police = group.players.filter(p => p.role === 'police' && p.isAlive);
      police.forEach(p => {
        io.to(p.id).emit('systemMessage', `Police confirmed investigation: ${target ? target.name : 'Unknown'}`);
      });
    }

    // Move to next phase
    if (group.phase === 'night-mafia') {
      if (group.nightTimer) clearTimeout(group.nightTimer);
      group.phase = 'night-doctor';
      startDoctorPhase(group);
    } else if (group.phase === 'night-doctor') {
      if (group.nightTimer) clearTimeout(group.nightTimer);
      group.phase = 'night-police';
      startPolicePhase(group);
    } else if (group.phase === 'night-police') {
      if (group.nightTimer) clearTimeout(group.nightTimer);
      
      // Send police result after confirmation
      if (group.nightActions.policeCheck) {
        const police = group.players.filter(p => p.role === 'police' && p.isAlive);
        police.forEach(p => {
          io.to(p.id).emit('policeResult', { 
            targetId: group.nightActions.policeCheck, 
            isMafia: group.nightActions.policeResult 
          });
        });
      }
      processNightResults(group);
    }
  });

  // Chat messages
  socket.on('sendMessage', ({ groupId, message, role }) => {
    const group = groups.get(groupId);
    if (!group) return;

    const player = group.players.find(p => p.id === socket.id);
    if (!player || !player.isAlive) return;

    const chatMessage = {
      playerId: socket.id,
      playerName: player.name,
      message,
      timestamp: Date.now()
    };

    // Send to appropriate players based on phase
    if (group.phase === 'night-mafia' && player.role === 'mafia') {
      const mafiaPlayers = group.players.filter(p => p.role === 'mafia' && p.isAlive);
      mafiaPlayers.forEach(m => {
        io.to(m.id).emit('chatMessage', chatMessage);
      });
    } else if (group.phase === 'night-doctor' && player.role === 'doctor') {
      const doctors = group.players.filter(p => p.role === 'doctor' && p.isAlive);
      doctors.forEach(d => {
        io.to(d.id).emit('chatMessage', chatMessage);
      });
    } else if (group.phase === 'night-police' && player.role === 'police') {
      const police = group.players.filter(p => p.role === 'police' && p.isAlive);
      police.forEach(p => {
        io.to(p.id).emit('chatMessage', chatMessage);
      });
    } else if (group.phase === 'day-discussion' || group.phase === 'day-voting') {
      io.to(groupId).emit('chatMessage', chatMessage);
    }
  });

  // Voting
  socket.on('vote', ({ groupId, targetId }) => {
    const group = groups.get(groupId);
    if (!group || (group.phase !== 'day-voting' && group.phase !== 'day-revoting')) return;

    const player = group.players.find(p => p.id === socket.id);
    if (player && player.isAlive) {
      group.votes.set(socket.id, targetId);
      
      // Calculate current vote counts
      const voteCounts = {};
      group.votes.forEach((tId) => {
        voteCounts[tId] = (voteCounts[tId] || 0) + 1;
      });
      
      const target = group.players.find(p => p.id === targetId);
      
      io.to(groupId).emit('voteUpdate', {
        voterId: socket.id,
        voterName: player.name,
        targetId,
        targetName: target ? target.name : 'Unknown',
        voteCounts
      });
    }
  });

  socket.on('endVoting', ({ groupId }) => {
    const group = groups.get(groupId);
    if (!group || (group.phase !== 'day-voting' && group.phase !== 'day-revoting')) return;

    const player = group.players.find(p => p.id === socket.id);
    if (!player || !player.isAlive) return;

    // Mark this player as finished voting
    group.votesFinished.add(socket.id);
    
    // Notify player that their vote is locked in
    io.to(socket.id).emit('voteLocked', { 
      message: 'Your vote has been locked in. Waiting for others...' 
    });
    
    // Get all alive players
    const alivePlayers = group.players.filter(p => p.isAlive);
    
    // Notify everyone about voting progress
    io.to(groupId).emit('votingProgress', {
      finished: group.votesFinished.size,
      total: alivePlayers.length
    });
    
    // Check if all alive players have finished voting
    if (group.votesFinished.size >= alivePlayers.length) {
      if (group.phase === 'day-voting') {
        processVotingResults(group);
      } else if (group.phase === 'day-revoting') {
        processRevotingResults(group, group.tiedPlayers || []);
      }
    }
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    
    // Remove player from all groups
    groups.forEach((group, groupId) => {
      const playerIndex = group.players.findIndex(p => p.id === socket.id);
      if (playerIndex !== -1) {
        const disconnectedPlayer = group.players[playerIndex];
        const playerName = disconnectedPlayer.name;
        const playerRole = disconnectedPlayer.role;
        const wasAlive = disconnectedPlayer.isAlive;
        
        group.players.splice(playerIndex, 1);
        
        if (group.players.length === 0) {
          groups.delete(groupId);
        } else {
          io.to(groupId).emit('playersUpdate', group.players);
          
          // Notify group about disconnection
          if (group.gameStarted) {
            // Notify everyone
            io.to(groupId).emit('playerDisconnected', {
              name: playerName,
              role: playerRole,
              wasAlive: wasAlive
            });
            
            // If disconnected player was mafia, notify mafia team
            if (playerRole === 'mafia') {
              const mafiaPlayers = group.players.filter(p => p.role === 'mafia' && p.isAlive);
              mafiaPlayers.forEach(m => {
                io.to(m.id).emit('systemMessage', `⚠️ ${playerName} (MAFIA) has disconnected from the game`);
              });
            }
            
            // Check win conditions after disconnection
            checkWinConditions(group);
          }
        }
      }
    });
  });

  // Audio communication
  socket.on('startAudio', ({ groupId }) => {
    socket.to(groupId).emit('playerAudioStart', socket.id);
  });

  socket.on('stopAudio', ({ groupId }) => {
    socket.to(groupId).emit('playerAudioStop', socket.id);
  });

  socket.on('audioData', ({ groupId, role, phase }) => {
    const group = groups.get(groupId);
    if (!group) return;

    const player = group.players.find(p => p.id === socket.id);
    if (!player || !player.isAlive) return;

    // Send audio only to appropriate players based on phase
    if (phase.includes('MAFIA') && player.role === 'mafia') {
      const mafiaPlayers = group.players.filter(p => p.role === 'mafia' && p.isAlive && p.id !== socket.id);
      mafiaPlayers.forEach(m => {
        io.to(m.id).emit('receiveAudio', { playerId: socket.id });
      });
    } else if (phase.includes('DOCTOR') && player.role === 'doctor') {
      const doctors = group.players.filter(p => p.role === 'doctor' && p.isAlive && p.id !== socket.id);
      doctors.forEach(d => {
        io.to(d.id).emit('receiveAudio', { playerId: socket.id });
      });
    } else if (phase.includes('POLICE') && player.role === 'police') {
      const police = group.players.filter(p => p.role === 'police' && p.isAlive && p.id !== socket.id);
      police.forEach(p => {
        io.to(p.id).emit('receiveAudio', { playerId: socket.id });
      });
    } else if (phase.includes('DAY') && player.isAlive) {
      // Broadcast to all alive players during day
      const alivePlayers = group.players.filter(p => p.isAlive && p.id !== socket.id);
      alivePlayers.forEach(p => {
        io.to(p.id).emit('receiveAudio', { playerId: socket.id });
      });
    }
  });
});

function startNightPhase(group) {
  const mafiaPlayers = group.players.filter(p => p.role === 'mafia' && p.isAlive);
  const alivePlayers = group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }));
  
  mafiaPlayers.forEach(m => {
    io.to(m.id).emit('nightPhase', {
      phase: 'mafia',
      message: 'Mafia, choose your target',
      players: alivePlayers,
      mafiaMembers: mafiaPlayers.map(p => ({ id: p.id, name: p.name })),
      currentTurn: 'Mafia',
      timeLimit: 60
    });
  });
  
  // Auto-advance after 60 seconds
  if (group.nightTimer) clearTimeout(group.nightTimer);
  group.nightTimer = setTimeout(() => {
    if (group.phase === 'night-mafia') {
      startDoctorPhase(group);
    }
  }, 60000);

  // Notify alive others they're waiting
  const otherAlivePlayers = group.players.filter(p => p.role !== 'mafia' && p.isAlive);
  otherAlivePlayers.forEach(p => {
    io.to(p.id).emit('nightPhase', {
      phase: 'waiting',
      message: 'Night time... Please wait',
      currentTurn: 'Mafia'
    });
  });
}

function startDoctorPhase(group) {
  const doctors = group.players.filter(p => p.role === 'doctor' && p.isAlive);
  
  // If all doctors are dead, show normal phase to everyone and skip to police phase after 20 seconds
  if (doctors.length === 0) {
    const allPlayers = group.players;
    allPlayers.forEach(p => {
      io.to(p.id).emit('nightPhase', {
        phase: 'waiting',
        message: 'Night time... Please wait',
        currentTurn: 'Doctor'
      });
    });
    
    // Auto-advance to police phase after 20 seconds
    if (group.nightTimer) clearTimeout(group.nightTimer);
    group.nightTimer = setTimeout(() => {
      if (group.phase === 'night-doctor') {
        group.phase = 'night-police';
        startPolicePhase(group);
      }
    }, 20000);
    return;
  }
  
  const alivePlayers = group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }));
  
  doctors.forEach(d => {
    io.to(d.id).emit('nightPhase', {
      phase: 'doctor',
      message: 'Doctor, choose who to save',
      players: alivePlayers,
      doctorMembers: doctors.map(p => ({ id: p.id, name: p.name })),
      currentTurn: 'Doctor',
      timeLimit: 60
    });
  });
  
  // Auto-advance after 60 seconds
  if (group.nightTimer) clearTimeout(group.nightTimer);
  group.nightTimer = setTimeout(() => {
    if (group.phase === 'night-doctor') {
      startPolicePhase(group);
    }
  }, 60000);

  const otherAlivePlayers = group.players.filter(p => p.role !== 'doctor' && p.isAlive);
  otherAlivePlayers.forEach(p => {
    io.to(p.id).emit('nightPhase', {
      phase: 'waiting',
      message: 'Night time... Please wait',
      currentTurn: 'Doctor'
    });
  });
}

function startPolicePhase(group) {
  const police = group.players.filter(p => p.role === 'police' && p.isAlive);
  
  // If all police are dead, show normal phase to everyone and skip to day phase after 20 seconds
  if (police.length === 0) {
    const allPlayers = group.players;
    allPlayers.forEach(p => {
      io.to(p.id).emit('nightPhase', {
        phase: 'waiting',
        message: 'Night time... Please wait',
        currentTurn: 'Police'
      });
    });
    
    // Auto-advance to day phase after 20 seconds
    if (group.nightTimer) clearTimeout(group.nightTimer);
    group.nightTimer = setTimeout(() => {
      if (group.phase === 'night-police') {
        processNightResults(group);
      }
    }, 20000);
    return;
  }
  
  const alivePlayers = group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }));
  
  police.forEach(p => {
    io.to(p.id).emit('nightPhase', {
      phase: 'police',
      message: 'Police, check someone',
      players: alivePlayers,
      policeMembers: police.map(p => ({ id: p.id, name: p.name })),
      currentTurn: 'Police',
      timeLimit: 60
    });
  });
  
  // Auto-advance after 60 seconds
  if (group.nightTimer) clearTimeout(group.nightTimer);
  group.nightTimer = setTimeout(() => {
    if (group.phase === 'night-police') {
      processNightResults(group);
    }
  }, 60000);

  const otherAlivePlayers = group.players.filter(p => p.role !== 'police' && p.isAlive);
  otherAlivePlayers.forEach(p => {
    io.to(p.id).emit('nightPhase', {
      phase: 'waiting',
      message: 'Night time... Please wait',
      currentTurn: 'Police'
    });
  });
}

function processNightResults(group) {
  const { mafiaTarget, doctorTarget } = group.nightActions;
  
  let killedPlayer = null;
  
  if (mafiaTarget && mafiaTarget !== doctorTarget) {
    const player = group.players.find(p => p.id === mafiaTarget);
    if (player) {
      player.isAlive = false;
      killedPlayer = player;
    }
  }

  // Reset night actions
  group.nightActions = {
    mafiaTarget: null,
    doctorTarget: null,
    policeCheck: null,
    policeResult: null
  };

  // Start day phase
  group.phase = 'day-discussion';
  group.turnStartTime = Date.now();
  group.votes.clear();

  io.to(group.id).emit('dayPhase', {
    killedPlayer: killedPlayer ? { id: killedPlayer.id, name: killedPlayer.name } : null,
    players: group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }))
  });

  // Auto start voting after 5 seconds
  setTimeout(() => {
    if (group.phase === 'day-discussion') {
      startVotingPhase(group);
    }
  }, 5000);
  
  // Auto end voting after 3 minutes (5 seconds delay + 180 seconds voting)
  setTimeout(() => {
    if (group.phase === 'day-voting') {
      processVotingResults(group);
    }
  }, 185000);
}

function startVotingPhase(group) {
  group.phase = 'day-voting';
  io.to(group.id).emit('votingPhase', {
    players: group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }))
  });
}

function startVotingPhase(group) {
  group.phase = 'day-voting';
  io.to(group.id).emit('votingPhase', {
    players: group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }))
  });
}

function processVotingResults(group) {
  const voteCounts = new Map();
  const voteDetails = [];
  
  group.votes.forEach((targetId, voterId) => {
    voteCounts.set(targetId, (voteCounts.get(targetId) || 0) + 1);
    const voter = group.players.find(p => p.id === voterId);
    const target = group.players.find(p => p.id === targetId);
    if (voter && target) {
      voteDetails.push({ voterName: voter.name, targetName: target.name });
    }
  });

  let maxVotes = 0;
  let playersWithMaxVotes = [];

  voteCounts.forEach((count, playerId) => {
    if (count > maxVotes) {
      maxVotes = count;
      playersWithMaxVotes = [playerId];
    } else if (count === maxVotes) {
      playersWithMaxVotes.push(playerId);
    }
  });

  // Check for tie
  if (playersWithMaxVotes.length > 1 && maxVotes > 0) {
    const tiedPlayers = playersWithMaxVotes.map(id => {
      const p = group.players.find(player => player.id === id);
      return { id: p.id, name: p.name };
    });
    
    io.to(group.id).emit('votingTie', {
      message: 'Vote is tied! Re-voting between tied players (1 minute)',
      tiedPlayers: tiedPlayers
    });
    
    // Clear votes and start revote with only tied players
    group.votes.clear();
    group.votesFinished.clear(); // Clear finished votes tracking
    group.tiedPlayers = tiedPlayers; // Store tied players for revote processing
    group.phase = 'day-revoting';
    
    // Start revote after 3 seconds
    setTimeout(() => {
      io.to(group.id).emit('revotingPhase', {
        players: tiedPlayers,
        timeLimit: 60
      });
      
      // Auto-end revote after 1 minute
      setTimeout(() => {
        if (group.phase === 'day-revoting') {
          processRevotingResults(group, tiedPlayers);
        }
      }, 60000);
    }, 3000);
    
    return;
  }

  let eliminatedPlayer = null;
  if (playersWithMaxVotes.length === 1 && maxVotes > 0) {
    const eliminatedId = playersWithMaxVotes[0];
    eliminatedPlayer = group.players.find(p => p.id === eliminatedId);
    if (eliminatedPlayer) {
      eliminatedPlayer.isAlive = false;
    }
  }

  io.to(group.id).emit('votingResults', {
    eliminatedPlayer: eliminatedPlayer ? {
      id: eliminatedPlayer.id,
      name: eliminatedPlayer.name,
      role: eliminatedPlayer.role === 'mafia' ? eliminatedPlayer.role : null,
      isMafia: eliminatedPlayer.role === 'mafia'
    } : null
  });

  // Check win conditions
  const alivePlayers = group.players.filter(p => p.isAlive);
  const aliveMafia = alivePlayers.filter(p => p.role === 'mafia');
  const aliveOthers = alivePlayers.filter(p => p.role !== 'mafia');

  if (aliveMafia.length === 0) {
    io.to(group.id).emit('gameOver', {
      winner: 'villagers',
      message: 'Villagers win! All mafia have been eliminated!'
    });
    return;
  }

  if (aliveMafia.length >= aliveOthers.length) {
    io.to(group.id).emit('gameOver', {
      winner: 'mafia',
      message: 'Mafia wins! They have taken over the village!'
    });
    return;
  }

  // Continue to next round
  group.votes.clear();
  group.votesFinished.clear();
  group.phase = 'night-mafia';
  group.turnStartTime = Date.now();
  
  setTimeout(() => {
    startNightPhase(group);
  }, 3000);
}

function processRevotingResults(group, tiedPlayers) {
  const voteCounts = new Map();
  
  group.votes.forEach((targetId, voterId) => {
    voteCounts.set(targetId, (voteCounts.get(targetId) || 0) + 1);
  });

  let maxVotes = 0;
  let playersWithMaxVotes = [];

  voteCounts.forEach((count, playerId) => {
    if (count > maxVotes) {
      maxVotes = count;
      playersWithMaxVotes = [playerId];
    } else if (count === maxVotes) {
      playersWithMaxVotes.push(playerId);
    }
  });

  // If still tied, no one dies
  if (playersWithMaxVotes.length > 1 || maxVotes === 0) {
    io.to(group.id).emit('votingResults', {
      eliminatedPlayer: null,
      message: 'Still tied or no votes. No one is eliminated.'
    });
  } else {
    const eliminatedId = playersWithMaxVotes[0];
    const eliminatedPlayer = group.players.find(p => p.id === eliminatedId);
    if (eliminatedPlayer) {
      eliminatedPlayer.isAlive = false;
    }
    
    io.to(group.id).emit('votingResults', {
      eliminatedPlayer: eliminatedPlayer ? {
        id: eliminatedPlayer.id,
        name: eliminatedPlayer.name,
        role: eliminatedPlayer.role,
        isMafia: eliminatedPlayer.role === 'mafia'
      } : null
    });
  }

  // Check win conditions
  const alivePlayers = group.players.filter(p => p.isAlive);
  const aliveMafia = alivePlayers.filter(p => p.role === 'mafia');
  const aliveOthers = alivePlayers.filter(p => p.role !== 'mafia');

  if (aliveMafia.length === 0) {
    io.to(group.id).emit('gameOver', {
      winner: 'villagers',
      message: 'Villagers win! All mafia have been eliminated!'
    });
    return;
  }

  if (aliveMafia.length >= aliveOthers.length) {
    io.to(group.id).emit('gameOver', {
      winner: 'mafia',
      message: 'Mafia wins! They have taken over the village!'
    });
    return;
  }

  // Continue to next round
  group.votes.clear();
  group.votesFinished.clear();
  group.phase = 'night-mafia';
  group.turnStartTime = Date.now();
  
  setTimeout(() => {
    startNightPhase(group);
  }, 3000);
}

function checkWinConditions(group) {
  const alivePlayers = group.players.filter(p => p.isAlive);
  const aliveMafia = alivePlayers.filter(p => p.role === 'mafia');
  const aliveOthers = alivePlayers.filter(p => p.role !== 'mafia');

  if (aliveMafia.length === 0) {
    io.to(group.id).emit('gameOver', {
      winner: 'villagers',
      message: 'Villagers win! All mafia have been eliminated!'
    });
    return;
  }

  if (aliveMafia.length >= aliveOthers.length) {
    io.to(group.id).emit('gameOver', {
      winner: 'mafia',
      message: 'Mafia wins! They have taken over the village!'
    });
    return;
  }
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
