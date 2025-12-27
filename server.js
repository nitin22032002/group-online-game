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

// Assign roles based on percentages or numbers
function assignRoles(playerCount, config = null) {
  let mafiaCount, policeCount, doctorCount;
  
  if (config && config.mode === 'number') {
    // Number mode - use exact counts
    mafiaCount = config.mafiaCount || 0;
    policeCount = config.policeCount || 0;
    doctorCount = config.doctorCount || 0;
    
    // Validate that counts don't exceed player count
    const totalSpecialRoles = mafiaCount + policeCount + doctorCount;
    if (totalSpecialRoles >= playerCount) {
      // Fall back to default percentages if invalid
      mafiaCount = Math.ceil(playerCount * 0.2);
      policeCount = Math.ceil(playerCount * 0.1);
      doctorCount = Math.ceil(playerCount * 0.1);
    }
  } else if (config && config.mode === 'percentage') {
    // Percentage mode - calculate from percentages
    const mafiaPercent = config.mafiaPercent / 100;
    const policePercent = config.policePercent / 100;
    const doctorPercent = config.doctorPercent / 100;
    
    mafiaCount = Math.ceil(playerCount * mafiaPercent);
    policeCount = Math.ceil(playerCount * policePercent);
    doctorCount = Math.ceil(playerCount * doctorPercent);
  } else {
    // Default percentages (20/10/10)
    mafiaCount = Math.ceil(playerCount * 0.2);
    policeCount = Math.ceil(playerCount * 0.1);
    doctorCount = Math.ceil(playerCount * 0.1);
  }
  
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
  socket.on('createGroup', ({ playerName, mode }) => {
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
      chatHistory: [],
      mode: mode || 'online', // online or offline
      godPlayer: null, // For offline mode
      config: null // Custom game configuration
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
    
    // Find a group that hasn't started yet and is in online mode
    let foundGroup = null;
    
    for (const [groupId, group] of groups.entries()) {
      if (!group.gameStarted && group.players.length < 20 && group.mode === 'online') {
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
  socket.on('startGame', ({ groupId, config }) => {
    const group = groups.get(groupId);
    
    if (!group || group.host !== socket.id) {
      socket.emit('error', 'Only host can start the game');
      return;
    }

    if (group.players.length < 5) {
      socket.emit('error', 'Need at least 5 players to start');
      return;
    }
    
    // Store custom config if provided
    if (config) {
      group.config = config;
    }
    
    // In offline mode, select a random God player
    if (group.mode === 'offline') {
      const randomIndex = Math.floor(Math.random() * group.players.length);
      group.godPlayer = group.players[randomIndex].id;
      
      // Assign roles to non-God players
      const nonGodPlayers = group.players.filter(p => p.id !== group.godPlayer);
      const roles = assignRoles(nonGodPlayers.length, group.config);
      
      group.players.forEach((player) => {
        if (player.id === group.godPlayer) {
          player.role = 'god';
        } else {
          const playerIndex = nonGodPlayers.findIndex(p => p.id === player.id);
          player.role = roles[playerIndex];
        }
      });
    } else {
      const roles = assignRoles(group.players.length, group.config);
      group.players.forEach((player, index) => {
        player.role = roles[index];
      });
    }

    group.gameStarted = true;
    group.phase = 'night-mafia';
    group.turnStartTime = Date.now();

    // Send role to each player privately
    group.players.forEach(player => {
      const isGod = group.mode === 'offline' && player.id === group.godPlayer;
      io.to(player.id).emit('roleAssigned', {
        role: player.role,
        isAlive: player.isAlive,
        players: group.players.map(p => ({ id: p.id, name: p.name, isAlive: p.isAlive })),
        isGod: isGod,
        mode: group.mode,
        allRoles: isGod ? group.players.map(p => ({ id: p.id, name: p.name, role: p.role })) : null
      });
    });

    io.to(groupId).emit('gameStarted');
    
    if (group.mode === 'offline') {
      startOfflineNightPhase(group);
    } else {
      startNightPhase(group);
    }
  });

  // Night actions
  socket.on('mafiaKill', ({ groupId, targetId }) => {
    const group = groups.get(groupId);
    if (!group || group.phase !== 'night-mafia') return;

    const player = group.players.find(p => p.id === socket.id);
    // In offline mode, allow God to perform action; otherwise check for mafia role
    const canPerformAction = (group.mode === 'offline' && socket.id === group.godPlayer) || 
                            (player && player.role === 'mafia' && player.isAlive);
    
    if (canPerformAction) {
      // Allow null targetId for skipping kill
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
    // In offline mode, allow God to perform action; otherwise check for doctor role
    const canPerformAction = (group.mode === 'offline' && socket.id === group.godPlayer) || 
                            (player && player.role === 'doctor' && player.isAlive);
    
    if (canPerformAction) {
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
    // In offline mode, allow God to perform action; otherwise check for police role
    const canPerformAction = (group.mode === 'offline' && socket.id === group.godPlayer) || 
                            (player && player.role === 'police' && player.isAlive);
    
    if (canPerformAction) {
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

    // Handle offline mode - God confirms each action sequentially
    if (group.mode === 'offline' && socket.id === group.godPlayer) {
      if (group.phase === 'night-mafia') {
        if (group.nightTimer) clearTimeout(group.nightTimer);
        startOfflineDoctorPhase(group);
      } else if (group.phase === 'night-doctor') {
        if (group.nightTimer) clearTimeout(group.nightTimer);
        startOfflinePolicePhase(group);
      } else if (group.phase === 'night-police') {
        if (group.nightTimer) clearTimeout(group.nightTimer);
        processNightResults(group);
      }
      return;
    }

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
    // Prevent God from voting in offline mode
    if (player && player.isAlive && !(group.mode === 'offline' && socket.id === group.godPlayer)) {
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
    
    // Prevent God from locking votes in offline mode
    if (group.mode === 'offline' && socket.id === group.godPlayer) return;

    // Mark this player as finished voting
    group.votesFinished.add(socket.id);
    
    // Notify player that their vote is locked in
    io.to(socket.id).emit('voteLocked', { 
      message: 'Your vote has been locked in. Waiting for others...' 
    });
    
    // Get all alive players (exclude God in offline mode)
    const alivePlayers = group.mode === 'offline'
      ? group.players.filter(p => p.isAlive && p.id !== group.godPlayer)
      : group.players.filter(p => p.isAlive);
    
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

  socket.on('restartGame', ({ groupId }) => {
    const group = groups.get(groupId);
    if (!group) return;

    // Store mode and config before reset
    const previousMode = group.mode;
    const previousConfig = { ...group.config };
    const previousNightTimer = group.config?.nightTimer || 60;
    const previousDayTimer = group.config?.dayTimer || 180;

    // Reset game state
    group.gameStarted = false;
    group.phase = 'waiting';
    group.nightActions = {
      mafiaTarget: null,
      doctorTarget: null,
      policeCheck: null,
      policeResult: null
    };
    group.votes.clear();
    group.votesFinished.clear();
    group.turnStartTime = null;
    
    // Restore mode and config
    group.mode = previousMode;
    group.config = previousConfig;
    group.godPlayer = null;
    
    // Clear any active timers
    if (group.nightTimer) {
      clearTimeout(group.nightTimer);
      group.nightTimer = null;
    }
    
    // Reset all players to alive and remove roles
    group.players.forEach(player => {
      player.isAlive = true;
      player.role = null;
    });

    // Notify all players about restart
    io.to(groupId).emit('gameRestarted', {
      mode: previousMode,
      config: previousConfig
    });
    io.to(groupId).emit('playersUpdate', group.players);
    
    console.log(`Game restarted in group ${groupId} with mode: ${previousMode}`);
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
        
        // If game has started, end the game immediately
        if (group.gameStarted) {
          io.to(groupId).emit('gameOver', {
            winner: 'none',
            message: `Game ended - ${playerName} disconnected from the game`,
            allRoles: group.players.map(p => ({ name: p.name, role: p.role }))
          });
          
          // Clean up timers
          if (group.nightTimer) clearTimeout(group.nightTimer);
          if (group.votingTimer) clearTimeout(group.votingTimer);
          
          // Delete the group
          groups.delete(groupId);
        } else {
          // Game not started, just remove player
          group.players.splice(playerIndex, 1);
          
          if (group.players.length === 0) {
            groups.delete(groupId);
          } else {
            io.to(groupId).emit('playersUpdate', group.players);
            io.to(groupId).emit('systemMessage', `${playerName} has left the waiting room`);
          }
        }
      }
    });
  });

  // Audio communication - WebRTC signaling
  socket.on('audioReady', ({ groupId }) => {const group = groups.get(groupId);if (!group) return;   const player = group.players.find(p => p.id === socket.id);    if (!player || !player.isAlive) return;    // Notify other players in the group to initiate connections\n    const otherPlayers = group.players.filter(p => p.id !== socket.id && p.isAlive);\n    otherPlayers.forEach(p => {\n      io.to(p.id).emit('initiateAudioConnection', { peerId: socket.id });\n    });\n  });\n\n  socket.on('audioStopped', ({ groupId }) => {\n    const group = groups.get(groupId);\n    if (!group) return;\n\n    // Notify other players that this peer disconnected audio\n    const otherPlayers = group.players.filter(p => p.id !== socket.id);\n    otherPlayers.forEach(p => {\n      io.to(p.id).emit('peerDisconnected', { peerId: socket.id });\n    });\n  });\n\n  socket.on('audioOffer', ({ groupId, targetId, offer }) => {\n    io.to(targetId).emit('audioOffer', {\n      fromId: socket.id,\n      offer: offer\n    });\n  });\n\n  socket.on('audioAnswer', ({ groupId, targetId, answer }) => {\n    io.to(targetId).emit('audioAnswer', {\n      fromId: socket.id,\n      answer: answer\n    });\n  });\n\n  socket.on('iceCandidate', ({ groupId, targetId, candidate }) => {\n    io.to(targetId).emit('iceCandidate', {\n      fromId: socket.id,\n      candidate: candidate\n    });\n  });
});

function startNightPhase(group) {
  const nightTimer = group.config?.nightTimer || 60;
  // Exclude God from target list in offline mode
  const alivePlayers = group.mode === 'offline'
    ? group.players.filter(p => p.isAlive && p.id !== group.godPlayer).map(p => ({ id: p.id, name: p.name }))
    : group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }));
  
  // In offline mode, send action prompt to God only
  if (group.mode === 'offline' && group.godPlayer) {
    const mafiaPlayers = group.players.filter(p => p.role === 'mafia' && p.isAlive);
    io.to(group.godPlayer).emit('nightPhase', {
      phase: 'mafia',
      message: 'Mafia, choose your target',
      players: alivePlayers,
      mafiaMembers: mafiaPlayers.map(p => ({ id: p.id, name: p.name })),
      currentTurn: 'Mafia'
    });
  } else {
    // Online mode: send to actual mafia players
    const mafiaPlayers = group.players.filter(p => p.role === 'mafia' && p.isAlive);
    mafiaPlayers.forEach(m => {
      io.to(m.id).emit('nightPhase', {
        phase: 'mafia',
        message: 'Mafia, choose your target',
        players: alivePlayers,
        mafiaMembers: mafiaPlayers.map(p => ({ id: p.id, name: p.name })),
        currentTurn: 'Mafia',
        timeLimit: nightTimer
      });
    });
  }
  
  // Auto-advance after configured time
  if (group.nightTimer) clearTimeout(group.nightTimer);
  group.nightTimer = setTimeout(() => {
    if (group.phase === 'night-mafia') {
      startDoctorPhase(group);
    }
  }, nightTimer * 1000);

  // Notify alive others they're waiting (skip God in offline mode)
  const otherAlivePlayers = group.mode === 'offline'
    ? group.players.filter(p => p.role !== 'mafia' && p.isAlive && p.id !== group.godPlayer)
    : group.players.filter(p => p.role !== 'mafia' && p.isAlive);
  otherAlivePlayers.forEach(p => {
    io.to(p.id).emit('nightPhase', {
      phase: 'waiting',
      message: 'Night time... Please wait',
      currentTurn: 'Mafia'
    });
  });
}

function startDoctorPhase(group) {
  const nightTimer = group.config?.nightTimer || 60;
  // Exclude God from target list in offline mode
  const alivePlayers = group.mode === 'offline'
    ? group.players.filter(p => p.isAlive && p.id !== group.godPlayer).map(p => ({ id: p.id, name: p.name }))
    : group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }));
  
  const doctors = group.players.filter(p => p.role === 'doctor' && p.isAlive);
  
  // If all doctors are dead, skip to police phase
  if (doctors.length === 0) {
    const allPlayers = group.players;
    allPlayers.forEach(p => {
      io.to(p.id).emit('nightPhase', {
        phase: 'waiting',
        message: 'Night time... Please wait',
        currentTurn: 'Doctor'
      });
    });
    
    if (group.nightTimer) clearTimeout(group.nightTimer);
    group.nightTimer = setTimeout(() => {
      if (group.phase === 'night-doctor') {
        group.phase = 'night-police';
        startPolicePhase(group);
      }
    }, 20000);
    return;
  }
  
  // In offline mode, send action prompt to God only (only if doctors are alive)
  if (group.mode === 'offline' && group.godPlayer) {
    io.to(group.godPlayer).emit('nightPhase', {
      phase: 'doctor',
      message: 'Doctor, choose who to save',
      players: alivePlayers,
      doctorMembers: doctors.map(p => ({ id: p.id, name: p.name })),
      currentTurn: 'Doctor'
    });
    
    // Send waiting message to all other players immediately
    const otherPlayers = group.players.filter(p => p.id !== group.godPlayer);
    otherPlayers.forEach(p => {
      io.to(p.id).emit('nightPhase', {
        phase: 'waiting',
        message: 'Night time... Please wait',
        currentTurn: 'Doctor'
      });
    });
    
    // Auto-advance after 20 seconds to give illusion of waiting
    if (group.nightTimer) clearTimeout(group.nightTimer);
    group.nightTimer = setTimeout(() => {
      if (group.phase === 'night-doctor') {
        startPolicePhase(group);
      }
    }, 20000);
    return;
  } else {
    // Online mode: send to actual doctor players
    doctors.forEach(d => {
      io.to(d.id).emit('nightPhase', {
        phase: 'doctor',
        message: 'Doctor, choose who to save',
        players: alivePlayers,
        doctorMembers: doctors.map(p => ({ id: p.id, name: p.name })),
        currentTurn: 'Doctor',
        timeLimit: nightTimer
      });
    });
  }
  
  // Auto-advance after configured time
  if (group.nightTimer) clearTimeout(group.nightTimer);
  group.nightTimer = setTimeout(() => {
    if (group.phase === 'night-doctor') {
      startPolicePhase(group);
    }
  }, nightTimer * 1000);

  // Notify alive others they're waiting (skip God in offline mode)
  const otherAlivePlayers = group.mode === 'offline'
    ? group.players.filter(p => p.role !== 'doctor' && p.isAlive && p.id !== group.godPlayer)
    : group.players.filter(p => p.role !== 'doctor' && p.isAlive);
  otherAlivePlayers.forEach(p => {
    io.to(p.id).emit('nightPhase', {
      phase: 'waiting',
      message: 'Night time... Please wait',
      currentTurn: 'Doctor'
    });
  });
}

function startPolicePhase(group) {
  const nightTimer = group.config?.nightTimer || 60;
  // Exclude God from target list in offline mode
  const alivePlayers = group.mode === 'offline'
    ? group.players.filter(p => p.isAlive && p.id !== group.godPlayer).map(p => ({ id: p.id, name: p.name }))
    : group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }));
  
  const police = group.players.filter(p => p.role === 'police' && p.isAlive);
  
  // If all police are dead, skip to day phase
  if (police.length === 0) {
    const allPlayers = group.players;
    allPlayers.forEach(p => {
      io.to(p.id).emit('nightPhase', {
        phase: 'waiting',
        message: 'Night time... Please wait',
        currentTurn: 'Police'
      });
    });
    
    if (group.nightTimer) clearTimeout(group.nightTimer);
    group.nightTimer = setTimeout(() => {
      if (group.phase === 'night-police') {
        processNightResults(group);
      }
    }, 20000);
    return;
  }
  
  // In offline mode, send action prompt to God only (only if police are alive)
  if (group.mode === 'offline' && group.godPlayer) {
    io.to(group.godPlayer).emit('nightPhase', {
      phase: 'police',
      message: 'Police, check someone',
      players: alivePlayers,
      policeMembers: police.map(p => ({ id: p.id, name: p.name })),
      currentTurn: 'Police'
    });
    
    // Send waiting message to all other players immediately
    const otherPlayers = group.players.filter(p => p.id !== group.godPlayer);
    otherPlayers.forEach(p => {
      io.to(p.id).emit('nightPhase', {
        phase: 'waiting',
        message: 'Night time... Please wait',
        currentTurn: 'Police'
      });
    });
    
    // Auto-advance after 20 seconds to give illusion of waiting
    if (group.nightTimer) clearTimeout(group.nightTimer);
    group.nightTimer = setTimeout(() => {
      if (group.phase === 'night-police') {
        processNightResults(group);
      }
    }, 5000);
    return;
  } else {
    // Online mode: send to actual police players
    police.forEach(p => {
      io.to(p.id).emit('nightPhase', {
        phase: 'police',
        message: 'Police, check someone',
        players: alivePlayers,
        policeMembers: police.map(p => ({ id: p.id, name: p.name })),
        currentTurn: 'Police',
        timeLimit: nightTimer
      });
    });
  }
  
  // Auto-advance after configured time
  if (group.nightTimer) clearTimeout(group.nightTimer);
  group.nightTimer = setTimeout(() => {
    if (group.phase === 'night-police') {
      processNightResults(group);
    }
  }, nightTimer * 1000);

  // Notify alive others they're waiting (skip God in offline mode)
  const otherAlivePlayers = group.mode === 'offline'
    ? group.players.filter(p => p.role !== 'police' && p.isAlive && p.id !== group.godPlayer)
    : group.players.filter(p => p.role !== 'police' && p.isAlive);
  otherAlivePlayers.forEach(p => {
    io.to(p.id).emit('nightPhase', {
      phase: 'waiting',
      message: 'Night time... Please wait',
      currentTurn: 'Police'
    });
  });
}

function startOfflineNightPhase(group) {
  group.phase = 'night-mafia';
  const godId = group.godPlayer;
  // Exclude God from target list
  const alivePlayers = group.players.filter(p => p.isAlive && p.id !== godId).map(p => ({ id: p.id, name: p.name }));
  
  // Send God interface for Mafia turn (no timer in offline mode)
  io.to(godId).emit('nightPhase', {
    phase: 'mafia',
    message: 'God Mode: Choose Mafia target',
    players: alivePlayers,
    currentTurn: 'Mafia'
  });
  
  // Send waiting message to all other players
  const otherPlayers = group.players.filter(p => p.id !== godId);
  otherPlayers.forEach(p => {
    io.to(p.id).emit('nightPhase', {
      phase: 'waiting',
      message: 'Night time... Please wait',
      currentTurn: 'Mafia'
    });
  });
}

function startOfflineDoctorPhase(group) {
  group.phase = 'night-doctor';
  const godId = group.godPlayer;
  // Exclude God from target list
  const alivePlayers = group.players.filter(p => p.isAlive && p.id !== godId).map(p => ({ id: p.id, name: p.name }));
  
  // Send God interface for Doctor turn (no timer in offline mode)
  io.to(godId).emit('nightPhase', {
    phase: 'doctor',
    message: 'God Mode: Choose Doctor save target',
    players: alivePlayers,
    currentTurn: 'Doctor'
  });
  
  // Send waiting message to all other players
  const otherPlayers = group.players.filter(p => p.id !== godId);
  otherPlayers.forEach(p => {
    io.to(p.id).emit('nightPhase', {
      phase: 'waiting',
      message: 'Night time... Please wait',
      currentTurn: 'Doctor'
    });
  });
}

function startOfflinePolicePhase(group) {
  group.phase = 'night-police';
  const godId = group.godPlayer;
  // Exclude God from target list
  const alivePlayers = group.players.filter(p => p.isAlive && p.id !== godId).map(p => ({ id: p.id, name: p.name }));
  
  // Send God interface for Police turn (no timer in offline mode)
  io.to(godId).emit('nightPhase', {
    phase: 'police',
    message: 'God Mode: Choose Police investigation target',
    players: alivePlayers,
    currentTurn: 'Police'
  });
  
  // Send waiting message to all other players
  const otherPlayers = group.players.filter(p => p.id !== godId);
  otherPlayers.forEach(p => {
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
  
  // Only process kill if mafia selected a target (not null/skip)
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
    killedPlayer: killedPlayer ? { 
      id: killedPlayer.id, 
      name: killedPlayer.name,
      role: killedPlayer.role === 'mafia' ? killedPlayer.role : null,
      isMafia: killedPlayer.role === 'mafia'
    } : null,
    players: group.players.filter(p => p.isAlive).map(p => ({ id: p.id, name: p.name }))
  });

  const dayTimer = group.config?.dayTimer || 180;
  
  // Auto start voting after 10 seconds
  setTimeout(() => {
    if (group.phase === 'day-discussion') {
      startVotingPhase(group);
    }
  }, 10000);
  
  // Auto end voting after configured day timer + 10 seconds delay
  setTimeout(() => {
    if (group.phase === 'day-voting') {
      processVotingResults(group);
    }
  }, (dayTimer * 1000) + 10000);
}

function startVotingPhase(group) {
  group.phase = 'day-voting';
  const dayTimer = group.config?.dayTimer || 180;
  
  // Exclude God from voting list in offline mode
  const votablePlayers = group.mode === 'offline' 
    ? group.players.filter(p => p.isAlive && p.id !== group.godPlayer)
    : group.players.filter(p => p.isAlive);
  
  io.to(group.id).emit('votingPhase', {
    players: votablePlayers.map(p => ({ id: p.id, name: p.name })),
    timeLimit: dayTimer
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
});
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});