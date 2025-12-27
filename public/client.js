const socket = io();

let currentGroupId = null;
let currentPlayerName = null;
let currentRole = null;
let isHost = false;
let selectedTarget = null;
let isPlayerAlive = true;
let playersData = []; // Store all players data
let localStream = null;
let peerConnections = new Map();
let isMicOn = false;
let isSpeakerOn = true;
let votingTimer = null;
let votingTimeRemaining = 180; // 3 minutes in seconds
let hasVoteLocked = false;
let nightTimer = null;
let nightTimeRemaining = 60; // 1 minute in seconds

// Load saved player name from localStorage
window.addEventListener('DOMContentLoaded', () => {
  const savedName = localStorage.getItem('mafiaPlayerName');
  if (savedName) {
    document.getElementById('playerName').value = savedName;
  }
});

// DOM Elements
const screens = {
  welcome: document.getElementById('welcomeScreen'),
  waitingRoom: document.getElementById('waitingRoom'),
  game: document.getElementById('gameScreen'),
  gameOver: document.getElementById('gameOverScreen')
};

// Welcome Screen
document.getElementById('createGroupBtn').addEventListener('click', () => {
  const playerName = document.getElementById('playerName').value.trim();
  if (!playerName) {
    showError('Please enter your name');
    return;
  }
  currentPlayerName = playerName;
  localStorage.setItem('mafiaPlayerName', playerName); // Save to localStorage
  socket.emit('createGroup', playerName);
  isHost = true;
});

document.getElementById('randomJoinBtn').addEventListener('click', () => {
  const playerName = document.getElementById('playerName').value.trim();
  if (!playerName) {
    showError('Please enter your name');
    return;
  }
  currentPlayerName = playerName;
  localStorage.setItem('mafiaPlayerName', playerName); // Save to localStorage
  socket.emit('joinRandomGroup', playerName);
});

document.getElementById('joinGroupBtn').addEventListener('click', () => {
  const playerName = document.getElementById('playerName').value.trim();
  const groupId = document.getElementById('groupIdInput').value.trim().toUpperCase();
  
  if (!playerName) {
    showError('Please enter your name');
    return;
  }
  
  if (!groupId) {
    showError('Please enter a group ID');
    return;
  }
  
  currentPlayerName = playerName;
  localStorage.setItem('mafiaPlayerName', playerName); // Save to localStorage
  currentGroupId = groupId;
  socket.emit('joinGroup', { groupId, playerName });
});

document.getElementById('copyGroupIdBtn').addEventListener('click', () => {
  const groupId = document.getElementById('displayGroupId').textContent;
  navigator.clipboard.writeText(groupId);
  showSuccess('Group ID copied to clipboard!');
});

document.getElementById('startGameBtn').addEventListener('click', () => {
  socket.emit('startGame', currentGroupId);
});

// Chat
document.getElementById('sendChatBtn').addEventListener('click', sendMessage);
document.getElementById('chatInput').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    sendMessage();
  }
});

function sendMessage() {
  const input = document.getElementById('chatInput');
  const message = input.value.trim();
  
  if (!message) return;
  
  socket.emit('sendMessage', {
    groupId: currentGroupId,
    message,
    role: currentRole
  });
  
  input.value = '';
}

// Night Actions
document.getElementById('confirmActionBtn').addEventListener('click', () => {
  if (selectedTarget) {
    socket.emit('confirmNightAction', { groupId: currentGroupId });
    document.getElementById('confirmActionBtn').style.display = 'none';
  }
});

// Voting
document.getElementById('endVotingBtn').addEventListener('click', () => {
  socket.emit('endVoting', { groupId: currentGroupId });
});

document.getElementById('backToMenuBtn').addEventListener('click', () => {
  location.reload();
});

// Audio Controls
document.getElementById('toggleMicBtn').addEventListener('click', toggleMicrophone);
document.getElementById('toggleSpeakerBtn').addEventListener('click', toggleSpeaker);

async function toggleMicrophone() {
  const btn = document.getElementById('toggleMicBtn');
  
  if (!isMicOn) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      isMicOn = true;
      btn.textContent = '🎤 Mic On';
      btn.classList.add('active');
      
      // Broadcast audio to group
      socket.emit('startAudio', { groupId: currentGroupId });
      broadcastAudio();
    } catch (err) {
      showError('Microphone access denied');
      console.error('Microphone error:', err);
    }
  } else {
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      localStream = null;
    }
    isMicOn = false;
    btn.textContent = '🎤 Mic Off';
    btn.classList.remove('active');
    socket.emit('stopAudio', { groupId: currentGroupId });
  }
}

function toggleSpeaker() {
  const btn = document.getElementById('toggleSpeakerBtn');
  isSpeakerOn = !isSpeakerOn;
  
  if (isSpeakerOn) {
    btn.textContent = '🔊 Speaker On';
    btn.classList.add('active');
  } else {
    btn.textContent = '🔇 Speaker Off';
    btn.classList.remove('active');
  }
  
  // Mute/unmute all remote audio
  document.querySelectorAll('.remote-audio').forEach(audio => {
    audio.muted = !isSpeakerOn;
  });
}

function broadcastAudio() {
  if (!localStream || !currentGroupId) return;
  
  // Send audio data through socket
  socket.emit('audioData', {
    groupId: currentGroupId,
    role: currentRole,
    phase: document.getElementById('currentPhase').textContent
  });
}

// Socket Events
socket.on('groupCreated', ({ groupId, playerName }) => {
  currentGroupId = groupId;
  showScreen('waitingRoom');
  document.getElementById('displayGroupId').textContent = groupId;
  document.getElementById('hostControls').style.display = 'block';
  document.getElementById('waitingMessage').style.display = 'none';
});

socket.on('groupJoined', ({ groupId, playerName }) => {
  currentGroupId = groupId; // Set the group ID
  showScreen('waitingRoom');
  document.getElementById('displayGroupId').textContent = groupId;
  if (!isHost) {
    document.getElementById('hostControls').style.display = 'none';
    document.getElementById('waitingMessage').style.display = 'block';
  }
});

socket.on('playersUpdate', (players) => {
  const playersList = document.getElementById('playersList');
  playersList.innerHTML = '';
  
  players.forEach(player => {
    const div = document.createElement('div');
    div.className = 'player-item';
    div.innerHTML = `
      <span>${player.name}</span>
      ${player.id === socket.id ? '<span class="host-badge">YOU</span>' : ''}
    `;
    playersList.appendChild(div);
  });
  
  // Update start button state
  const startBtn = document.getElementById('startGameBtn');
  if (startBtn) {
    startBtn.disabled = players.length < 5;
  }
});

socket.on('roleAssigned', ({ role, isAlive, players }) => {
  currentRole = role;
  isPlayerAlive = true; // Always start as alive when role is assigned
  showScreen('game');
  
  const roleSpan = document.getElementById('playerRole');
  roleSpan.textContent = role.toUpperCase();
  roleSpan.className = `role-badge role-${role}`;
  
  updatePlayersList(players);
});

socket.on('gameStarted', () => {
  // Game is starting
});

socket.on('nightPhase', ({ phase, message, players, mafiaMembers, doctorMembers, policeMembers, currentTurn, timeLimit }) => {
  // Start night phase timer if timeLimit provided
  if (timeLimit && (phase === 'mafia' || phase === 'doctor' || phase === 'police')) {
    nightTimeRemaining = timeLimit;
    if (nightTimer) clearInterval(nightTimer);
    nightTimer = setInterval(() => {
      nightTimeRemaining--;
      updateNightTimer();
      if (nightTimeRemaining <= 0) {
        clearInterval(nightTimer);
        nightTimer = null;
      }
    }, 1000);
  }
  
  document.getElementById('currentPhase').textContent = `NIGHT PHASE - ${currentTurn} Turn`;
  document.getElementById('gameMessage').textContent = message;
  
  // Store players data globally
  if (players) {
    playersData = players;
  }
  
  // Hide all action panels
  document.getElementById('nightActions').style.display = 'none';
  document.getElementById('dayActions').style.display = 'none';
  document.getElementById('waitingPanel').style.display = 'none';
  
  // Check if current player is dead
  if (!isPlayerAlive) {
    document.getElementById('waitingPanel').style.display = 'block';
    document.querySelector('#waitingPanel p').textContent = '💀 You are dead. Spectating the game...';
    document.getElementById('chatInput').disabled = true;
    document.getElementById('sendChatBtn').disabled = true;
    document.getElementById('chatInput').placeholder = 'Dead players cannot chat';
    return;
  }
  
  if (phase === 'waiting') {
    document.getElementById('waitingPanel').style.display = 'block';
    document.querySelector('#waitingPanel p').textContent = 'Please wait while others make their moves...';
  } else {
    document.getElementById('nightActions').style.display = 'block';
    
    // Show and initialize timer
    const timerDiv = document.getElementById('nightTimer');
    if (timerDiv && timeLimit) {
      timerDiv.style.display = 'block';
      updateNightTimer();
    }
    
    document.getElementById('nightActionTitle').textContent = 
      phase === 'mafia' ? 'Choose a target to kill' :
      phase === 'doctor' ? 'Choose a target to save' :
      'Choose a target to investigate';
    
    const targetSelection = document.getElementById('targetSelection');
    targetSelection.innerHTML = '';
    
    if (players) {
      players.forEach(player => {
        // Doctors can select themselves, others cannot
        if (phase === 'doctor' || player.id !== socket.id) {
          const btn = document.createElement('button');
          btn.className = 'target-btn';
          btn.textContent = player.name;
          btn.dataset.targetId = player.id;
          btn.onclick = function() { selectTarget(player.id, phase, btn); };
          targetSelection.appendChild(btn);
        }
      });
    }
    
    // Show team members if applicable
    if (mafiaMembers && mafiaMembers.length > 1) {
      addSystemMessage(`Your mafia team: ${mafiaMembers.map(m => m.name).join(', ')}`);
    }
    if (doctorMembers && doctorMembers.length > 1) {
      addSystemMessage(`Your doctor team: ${doctorMembers.map(d => d.name).join(', ')}`);
    }
    if (policeMembers && policeMembers.length > 1) {
      addSystemMessage(`Your police team: ${policeMembers.map(p => p.name).join(', ')}`);
    }
  }
});

socket.on('mafiaTargetSelected', (targetId) => {
  updateTargetSelection(targetId);
});

socket.on('doctorTargetSelected', (targetId) => {
  updateTargetSelection(targetId);
});

socket.on('policeTargetSelected', (targetId) => {
  updateTargetSelection(targetId);
});

socket.on('policeResult', ({ targetId, isMafia }) => {
  // Find the player name from stored players data
  const player = playersData.find(p => p.id === targetId);
  const playerName = player ? player.name : 'Unknown';
  
  addSystemMessage(`Investigation result: ${playerName} is ${isMafia ? '\u26a0\ufe0f MAFIA' : '\u2705 NOT MAFIA'}`);
});

socket.on('dayPhase', ({ killedPlayer, players }) => {
  // Clear night timer when day phase starts
  if (nightTimer) {
    clearInterval(nightTimer);
    nightTimer = null;
  }
  
  document.getElementById('currentPhase').textContent = 'DAY PHASE - DISCUSSION';
  document.getElementById('nightActions').style.display = 'none';
  document.getElementById('dayActions').style.display = 'block';
  document.getElementById('waitingPanel').style.display = 'none';
  
  const resultsDiv = document.getElementById('nightResults');
  if (killedPlayer) {
    resultsDiv.innerHTML = `<h3>Night Results</h3><p>💀 ${killedPlayer.name} was killed during the night!</p>`;
    document.getElementById('gameMessage').textContent = `${killedPlayer.name} has died!`;
    
    // Check if the killed player is the current player
    if (killedPlayer.id === socket.id) {
      isPlayerAlive = false;
    }
  } else {
    resultsDiv.innerHTML = `<h3>Night Results</h3><p>✅ No one died during the night!</p>`;
    document.getElementById('gameMessage').textContent = 'Everyone survived the night!';
  }
  
  updatePlayersList(players);
  
  // Check if current player is dead
  if (!isPlayerAlive) {
    // Dead player - show spectator message
    document.getElementById('dayActions').style.display = 'none';
    document.getElementById('waitingPanel').style.display = 'block';
    document.querySelector('#waitingPanel p').textContent = '💀 You are dead. Spectating the game...';
    document.getElementById('chatInput').disabled = true;
    document.getElementById('sendChatBtn').disabled = true;
  }
});

function startVotingPhase(players) {
  // Check if current player is alive
  if (!isPlayerAlive) {
    // Dead players can't vote
    document.getElementById('dayActions').style.display = 'none';
    document.getElementById('waitingPanel').style.display = 'block';
    document.querySelector('#waitingPanel p').textContent = '💀 You are dead. Spectating the voting...';
    return;
  }
  
  hasVoteLocked = false; // Reset vote lock status
  
  document.getElementById('currentPhase').textContent = 'DAY PHASE - VOTING';
  document.getElementById('gameMessage').textContent = 'Vote to eliminate someone!';
  document.getElementById('votingPanel').style.display = 'block';
  document.getElementById('endVotingBtn').style.display = 'block';
  document.getElementById('endVotingBtn').textContent = 'Lock In Vote';
  document.getElementById('endVotingBtn').disabled = false;
  
  // Start 3-minute timer
  votingTimeRemaining = 180;
  updateVotingTimer();
  
  if (votingTimer) {
    clearInterval(votingTimer);
  }
  
  votingTimer = setInterval(() => {
    votingTimeRemaining--;
    updateVotingTimer();
    
    if (votingTimeRemaining <= 0) {
      clearInterval(votingTimer);
      votingTimer = null;
      // Auto end voting
      socket.emit('endVoting', { groupId: currentGroupId });
    }
  }, 1000);
  
  const voteSelection = document.getElementById('voteSelection');
  voteSelection.innerHTML = '';
  
  players.forEach(player => {
    // Allow voting for anyone including self
    const btn = document.createElement('button');
    btn.className = 'target-btn';
    btn.textContent = player.name + (player.id === socket.id ? ' (You)' : '');
    btn.dataset.playerId = player.id;
    btn.onclick = function() { vote(player.id, btn); };
    voteSelection.appendChild(btn);
  });
}

function updateVotingTimer() {
  const minutes = Math.floor(votingTimeRemaining / 60);
  const seconds = votingTimeRemaining % 60;
  const timerDiv = document.getElementById('votingTimer');
  
  if (timerDiv) {
    timerDiv.textContent = `Time remaining: ${minutes}:${seconds.toString().padStart(2, '0')}`;
    
    // Add warning class when less than 30 seconds
    if (votingTimeRemaining <= 30) {
      timerDiv.classList.add('warning');
    } else {
      timerDiv.classList.remove('warning');
    }
  }
}

function updateNightTimer() {
  const minutes = Math.floor(nightTimeRemaining / 60);
  const seconds = nightTimeRemaining % 60;
  const timerDiv = document.getElementById('nightTimer');
  
  if (timerDiv) {
    timerDiv.textContent = `Time remaining: ${minutes}:${seconds.toString().padStart(2, '0')}`;
    
    // Add warning class when less than 15 seconds
    if (nightTimeRemaining <= 15) {
      timerDiv.classList.add('warning');
    } else {
      timerDiv.classList.remove('warning');
    }
  }
}

socket.on('votingPhase', ({ players }) => {
  startVotingPhase(players);
});

socket.on('voteUpdate', ({ voterId, voterName, targetId, targetName, voteCounts }) => {
  // Show who voted for whom
  addSystemMessage(`${voterName} voted for ${targetName}`);
  
  // Update vote count badges on buttons
  document.querySelectorAll('#voteSelection .target-btn').forEach(btn => {
    const playerId = btn.dataset.playerId;
    const voteCount = voteCounts[playerId] || 0;
    
    // Remove old badge if exists
    const oldBadge = btn.querySelector('.vote-badge');
    if (oldBadge) {
      oldBadge.remove();
    }
    
    // Add new badge if there are votes
    if (voteCount > 0) {
      const badge = document.createElement('span');
      badge.className = 'vote-badge';
      badge.textContent = voteCount;
      btn.appendChild(badge);
    }
  });
});

socket.on('votingResults', ({ eliminatedPlayer }) => {
  // Clear voting timer
  if (votingTimer) {
    clearInterval(votingTimer);
    votingTimer = null;
  }
  
  document.getElementById('votingPanel').style.display = 'none';
  document.getElementById('endVotingBtn').style.display = 'none';
  
  const resultsDiv = document.getElementById('nightResults');
  if (eliminatedPlayer) {
    let roleInfo = '';
    if (eliminatedPlayer.isMafia) {
      roleInfo = `<p>They were a <strong>MAFIA</strong> 🔪</p>`;
    } else if (eliminatedPlayer.role === 'police') {
      roleInfo = `<p>They were a <strong>POLICE</strong> 👮</p>`;
    } else if (eliminatedPlayer.role === 'doctor') {
      roleInfo = `<p>They were a <strong>DOCTOR</strong> 💉</p>`;
    } else {
      roleInfo = `<p>They were a <strong>VILLAGER</strong> 👤</p>`;
    }
    
    resultsDiv.innerHTML = `
      <h3>Voting Results</h3>
      <p>💀 ${eliminatedPlayer.name} was eliminated!</p>
      ${roleInfo}
    `;
    
    // Check if the eliminated player is the current player
    if (eliminatedPlayer.id === socket.id) {
      isPlayerAlive = false;
      
      // Switch to spectator mode immediately
      document.getElementById('nightActions').style.display = 'none';
      document.getElementById('dayActions').style.display = 'none';
      document.getElementById('waitingPanel').style.display = 'block';
      document.querySelector('#waitingPanel p').textContent = '💀 You have been eliminated. You are now spectating the game.';
      
      // Disable all interactive elements
      document.querySelectorAll('.target-btn').forEach(btn => btn.disabled = true);
      document.getElementById('confirmActionBtn').disabled = true;
    }
    
    if (eliminatedPlayer.isMafia) {
      addSystemMessage('✅ A mafia member has been eliminated!');
    } else {
      addSystemMessage('❓ Someone was eliminated. Were they innocent?');
    }
  } else {
    resultsDiv.innerHTML = `<h3>Voting Results</h3><p>No one was eliminated (no votes).</p>`;
  }
});

socket.on('votingTie', ({ message, tiedPlayers }) => {
  // Clear voting timer
  if (votingTimer) {
    clearInterval(votingTimer);
    votingTimer = null;
  }
  
  document.getElementById('votingPanel').style.display = 'none';
  document.getElementById('endVotingBtn').style.display = 'none';
  
  const resultsDiv = document.getElementById('nightResults');
  const playerNames = tiedPlayers.map(p => p.name).join(', ');
  resultsDiv.innerHTML = `
    <h3>Voting Results - TIE!</h3>
    <p>⚠️ ${message}</p>
    <p>Tied players: ${playerNames}</p>
  `;
  
  addSystemMessage(message);
});

socket.on('revotingPhase', ({ players, timeLimit }) => {
  if (!isPlayerAlive) {
    return;
  }
  
  hasVoteLocked = false; // Reset vote lock status
  
  document.getElementById('currentPhase').textContent = 'DAY PHASE - RE-VOTING';
  document.getElementById('gameMessage').textContent = 'Re-vote between tied players!';
  document.getElementById('votingPanel').style.display = 'block';
  document.getElementById('endVotingBtn').style.display = 'block';
  document.getElementById('endVotingBtn').textContent = 'Lock In Vote';
  document.getElementById('endVotingBtn').disabled = false;
  
  // Start timer for revoting (1 minute)
  votingTimeRemaining = timeLimit || 60;
  updateVotingTimer();
  
  if (votingTimer) {
    clearInterval(votingTimer);
  }
  
  votingTimer = setInterval(() => {
    votingTimeRemaining--;
    updateVotingTimer();
    
    if (votingTimeRemaining <= 0) {
      clearInterval(votingTimer);
      votingTimer = null;
    }
  }, 1000);
  
  const voteSelection = document.getElementById('voteSelection');
  voteSelection.innerHTML = '';
  
  // Show only tied players
  players.forEach(player => {
    const btn = document.createElement('button');
    btn.className = 'target-btn';
    btn.textContent = player.name;
    btn.dataset.playerId = player.id;
    btn.onclick = function() { vote(player.id, btn); };
    voteSelection.appendChild(btn);
  });
  
  addSystemMessage('Re-voting started! Choose between tied players.');
});

socket.on('voteLocked', ({ message }) => {
  hasVoteLocked = true;
  document.getElementById('endVotingBtn').disabled = true;
  document.getElementById('endVotingBtn').textContent = '✅ Vote Locked';
  
  // Disable voting buttons
  document.querySelectorAll('#voteSelection .target-btn').forEach(btn => {
    btn.disabled = true;
    btn.style.cursor = 'not-allowed';
    btn.style.opacity = '0.6';
  });
  
  addSystemMessage(message);
});

socket.on('votingProgress', ({ finished, total }) => {
  const progressMsg = `Voting Progress: ${finished}/${total} players have locked in their votes`;
  document.getElementById('gameMessage').textContent = progressMsg;
});

socket.on('gameOver', ({ winner, message }) => {
  showScreen('gameOver');
  document.getElementById('gameOverTitle').textContent = 
    winner === 'villagers' ? '🎉 VILLAGERS WIN! 🎉' : '🔪 MAFIA WINS! 🔪';
  document.getElementById('gameOverMessage').textContent = message;
});

socket.on('chatMessage', ({ playerName, message }) => {
  addChatMessage(playerName, message);
});

socket.on('systemMessage', (message) => {
  addSystemMessage(message);
});

socket.on('playerDisconnected', ({ name, role, wasAlive }) => {
  if (wasAlive) {
    addSystemMessage(`⚠️ ${name} has disconnected from the game`);
  }
  // Update players list will be handled by playersUpdate event
});

socket.on('error', (message) => {
  showError(message);
});

// Helper Functions
function showScreen(screenName) {
  Object.values(screens).forEach(screen => screen.classList.remove('active'));
  screens[screenName].classList.add('active');
}

function showError(message) {
  const toast = document.getElementById('errorToast');
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3000);
}

function showSuccess(message) {
  const toast = document.getElementById('errorToast');
  toast.style.background = '#4CAF50';
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => {
    toast.classList.remove('show');
    toast.style.background = '#f44336';
  }, 3000);
}

function updatePlayersList(players) {
  const playersList = document.getElementById('gamePlayers');
  playersList.innerHTML = '';
  
  players.forEach(player => {
    const div = document.createElement('div');
    div.className = `player-item ${player.isAlive ? '' : 'dead'}`;
    div.innerHTML = `
      <span>${player.name} ${player.id === socket.id ? '(You)' : ''}</span>
      <span>${player.isAlive ? '💚' : '💀'}</span>
    `;
    playersList.appendChild(div);
  });
}

function selectTarget(targetId, phase, buttonElement) {
  selectedTarget = targetId;
  
  // Update UI
  document.querySelectorAll('.target-btn').forEach(btn => {
    btn.classList.remove('selected');
  });
  if (buttonElement) {
    buttonElement.classList.add('selected');
  }
  
  // Emit action
  if (phase === 'mafia') {
    socket.emit('mafiaKill', { groupId: currentGroupId, targetId });
  } else if (phase === 'doctor') {
    socket.emit('doctorSave', { groupId: currentGroupId, targetId });
  } else if (phase === 'police') {
    socket.emit('policeCheck', { groupId: currentGroupId, targetId });
  }
  
  document.getElementById('confirmActionBtn').style.display = 'block';
}

function updateTargetSelection(targetId) {
  document.querySelectorAll('.target-btn').forEach(btn => {
    btn.classList.remove('selected');
    // Check if this button's onclick calls selectTarget with the targetId
    if (btn.dataset && btn.dataset.targetId === targetId) {
      btn.classList.add('selected');
    }
  });
  
  selectedTarget = targetId;
  document.getElementById('confirmActionBtn').style.display = 'block';
}

function vote(targetId, buttonElement) {
  if (hasVoteLocked) {
    showError('Your vote is already locked in!');
    return;
  }
  
  socket.emit('vote', { groupId: currentGroupId, targetId });
  
  document.querySelectorAll('#voteSelection .target-btn').forEach(btn => {
    btn.classList.remove('selected');
  });
  buttonElement.classList.add('selected');
  
  addSystemMessage(`You voted for ${buttonElement.textContent}`);
}

function addChatMessage(playerName, message) {
  const chatMessages = document.getElementById('chatMessages');
  const div = document.createElement('div');
  div.className = 'chat-message';
  div.innerHTML = `<span class="sender">${playerName}:</span>${message}`;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function addSystemMessage(message) {
  const chatMessages = document.getElementById('chatMessages');
  const div = document.createElement('div');
  div.className = 'chat-message';
  div.style.background = 'rgba(255, 215, 0, 0.2)';
  div.innerHTML = `<span class="sender">SYSTEM:</span>${message}`;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}
