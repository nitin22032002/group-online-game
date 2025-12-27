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

const iceServers = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

// Load saved player name from localStorage
window.addEventListener('DOMContentLoaded', () => {
  const savedName = localStorage.getItem('mafiaPlayerName');
  if (savedName) {
    document.getElementById('playerName').value = savedName;
  }
  
  // Toggle players list
  const togglePlayersBtn = document.getElementById('togglePlayersBtn');
  const playersSidebar = document.getElementById('playersSidebar');
  
  if (togglePlayersBtn && playersSidebar) {
    togglePlayersBtn.addEventListener('click', () => {
      if (playersSidebar.style.display === 'none') {
        playersSidebar.style.display = 'flex';
        togglePlayersBtn.classList.add('active');
      } else {
        playersSidebar.style.display = 'none';
        togglePlayersBtn.classList.remove('active');
      }
    });
  }
});

// DOM Elements
const screens = {
  welcome: document.getElementById('welcomeScreen'),
  waitingRoom: document.getElementById('waitingRoom'),
  game: document.getElementById('gameScreen'),
  gameOver: document.getElementById('gameOverScreen')
};

let selectedGameMode = 'online';

// Update random join button state based on mode
function updateRandomJoinButton() {
  const randomJoinBtn = document.getElementById('randomJoinBtn');
  const mode = document.querySelector('input[name="gameModeWelcome"]:checked').value;
  
  if (mode === 'offline') {
    randomJoinBtn.disabled = true;
    randomJoinBtn.style.opacity = '0.5';
    randomJoinBtn.style.cursor = 'not-allowed';
    randomJoinBtn.title = 'Random join not available in offline mode';
  } else {
    randomJoinBtn.disabled = false;
    randomJoinBtn.style.opacity = '1';
    randomJoinBtn.style.cursor = 'pointer';
    randomJoinBtn.title = '';
  }
}

// Listen to mode changes
document.querySelectorAll('input[name="gameModeWelcome"]').forEach(radio => {
  radio.addEventListener('change', (e) => {
    selectedGameMode = e.target.value;
    updateRandomJoinButton();
  });
});

// Initialize button state
updateRandomJoinButton();

// Welcome Screen
document.getElementById('createGroupBtn').addEventListener('click', () => {
  const playerName = document.getElementById('playerName').value.trim();
  if (!playerName) {
    showError('Please enter your name');
    return;
  }
  
  const gameMode = document.querySelector('input[name="gameModeWelcome"]:checked').value;
  
  currentPlayerName = playerName;
  localStorage.setItem('mafiaPlayerName', playerName); // Save to localStorage
  socket.emit('createGroup', { playerName, mode: gameMode });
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

// Custom configuration toggle
document.getElementById('useCustomConfig').addEventListener('change', (e) => {
  const panel = document.getElementById('customConfigPanel');
  panel.style.display = e.target.checked ? 'block' : 'none';
});

// Toggle between percentage and number mode
document.getElementById('configMode').addEventListener('change', function() {
  const isPercentage = this.value === 'percentage';
  
  // Update unit labels
  document.getElementById('mafiaUnit').textContent = isPercentage ? '%' : '';
  document.getElementById('policeUnit').textContent = isPercentage ? '%' : '';
  document.getElementById('doctorUnit').textContent = isPercentage ? '%' : '';
  
  // Update input constraints
  if (isPercentage) {
    document.getElementById('mafiaValue').max = 100;
    document.getElementById('policeValue').max = 100;
    document.getElementById('doctorValue').max = 100;
  } else {
    document.getElementById('mafiaValue').removeAttribute('max');
    document.getElementById('policeValue').removeAttribute('max');
    document.getElementById('doctorValue').removeAttribute('max');
  }
  
  updateVillagerDisplay();
});

// Update villager display dynamically
function updateVillagerDisplay() {
  const configMode = document.getElementById('configMode').value;
  const mafia = parseInt(document.getElementById('mafiaValue').value) || 0;
  const police = parseInt(document.getElementById('policeValue').value) || 0;
  const doctor = parseInt(document.getElementById('doctorValue').value) || 0;
  
  const villagerDisplay = document.getElementById('villagerDisplay');
  
  if (configMode === 'percentage') {
    const villagers = 100 - mafia - police - doctor;
    villagerDisplay.textContent = `Villagers: ${villagers}%`;
    villagerDisplay.style.color = villagers < 0 ? '#ff0000' : '#ffffff';
  } else {
    villagerDisplay.textContent = 'Villagers: (Remaining players)';
    villagerDisplay.style.color = '#ffffff';
  }
}

// Update villager percentage dynamically (old function for compatibility)
function updateVillagerPercent() {
  updateVillagerDisplay();
}

document.getElementById('mafiaValue').addEventListener('input', updateVillagerDisplay);
document.getElementById('policeValue').addEventListener('input', updateVillagerDisplay);
document.getElementById('doctorValue').addEventListener('input', updateVillagerDisplay);

document.getElementById('startGameBtn').addEventListener('click', () => {
  const useCustomConfig = document.getElementById('useCustomConfig').checked;
  
  let config = null;
  if (useCustomConfig) {
    const configMode = document.getElementById('configMode').value;
    const mafia = parseInt(document.getElementById('mafiaValue').value) || 0;
    const police = parseInt(document.getElementById('policeValue').value) || 0;
    const doctor = parseInt(document.getElementById('doctorValue').value) || 0;
    
    if (configMode === 'percentage') {
      const villagers = 100 - mafia - police - doctor;
      if (villagers < 0) {
        showError('Role percentages exceed 100%!');
        return;
      }
      
      config = {
        mode: 'percentage',
        mafiaPercent: mafia,
        policePercent: police,
        doctorPercent: doctor,
        nightTimer: parseInt(document.getElementById('nightTimerInput').value) || 60,
        dayTimer: parseInt(document.getElementById('dayTimerInput').value) || 180
      };
    } else {
      config = {
        mode: 'number',
        mafiaCount: mafia,
        policeCount: police,
        doctorCount: doctor,
        nightTimer: parseInt(document.getElementById('nightTimerInput').value) || 60,
        dayTimer: parseInt(document.getElementById('dayTimerInput').value) || 180
      };
    }
  }
  
  socket.emit('startGame', { groupId: currentGroupId, config });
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
  // Allow confirmation even when selectedTarget is null (skip option)
  if (selectedTarget !== undefined) {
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

document.getElementById('restartGameBtn').addEventListener('click', () => {
  if (currentGroupId) {
    socket.emit('restartGame', { groupId: currentGroupId });
  }
});

// Audio Controls
document.getElementById('toggleMicBtn').addEventListener('click', toggleMicrophone);
document.getElementById('toggleSpeakerBtn').addEventListener('click', toggleSpeaker);

async function toggleMicrophone() {
  const btn = document.getElementById('toggleMicBtn');
  
  if (!isMicOn) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      isMicOn = true;
      btn.textContent = '🎤 Mic On';
      btn.classList.add('active');
      
      // Signal to server that we're ready for audio
      socket.emit('audioReady', { groupId: currentGroupId });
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
    
    // Close all peer connections
    peerConnections.forEach(pc => pc.close());
    peerConnections.clear();
    
    socket.emit('audioStopped', { groupId: currentGroupId });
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

// WebRTC Audio Functions
async function createPeerConnection(peerId) {
  const pc = new RTCPeerConnection(iceServers);
  peerConnections.set(peerId, pc);
  
  // Add local stream tracks
  if (localStream) {
    localStream.getTracks().forEach(track => {
      pc.addTrack(track, localStream);
    });
  }
  
  // Handle incoming audio tracks
  pc.ontrack = (event) => {
    const remoteStream = event.streams[0];
    playRemoteAudio(peerId, remoteStream);
  };
  
  // Handle ICE candidates
  pc.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('iceCandidate', {
        groupId: currentGroupId,
        targetId: peerId,
        candidate: event.candidate
      });
    }
  };
  
  return pc;
}

function playRemoteAudio(peerId, stream) {
  let audioElement = document.getElementById(`audio-${peerId}`);
  
  if (!audioElement) {
    audioElement = document.createElement('audio');
    audioElement.id = `audio-${peerId}`;
    audioElement.className = 'remote-audio';
    audioElement.autoplay = true;
    audioElement.muted = !isSpeakerOn;
    document.body.appendChild(audioElement);
  }
  
  audioElement.srcObject = stream;
}

// Socket events for WebRTC signaling
socket.on('audioOffer', async ({ fromId, offer }) => {
  if (!localStream) return;
  
  const pc = await createPeerConnection(fromId);
  await pc.setRemoteDescription(new RTCSessionDescription(offer));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  
  socket.emit('audioAnswer', {
    groupId: currentGroupId,
    targetId: fromId,
    answer: answer
  });
});

socket.on('audioAnswer', async ({ fromId, answer }) => {
  const pc = peerConnections.get(fromId);
  if (pc) {
    await pc.setRemoteDescription(new RTCSessionDescription(answer));
  }
});

socket.on('iceCandidate', async ({ fromId, candidate }) => {
  const pc = peerConnections.get(fromId);
  if (pc) {
    await pc.addIceCandidate(new RTCIceCandidate(candidate));
  }
});

socket.on('initiateAudioConnection', async ({ peerId }) => {
  if (!localStream) return;
  
  const pc = await createPeerConnection(peerId);
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  
  socket.emit('audioOffer', {
    groupId: currentGroupId,
    targetId: peerId,
    offer: offer
  });
});

socket.on('peerDisconnected', ({ peerId }) => {
  const pc = peerConnections.get(peerId);
  if (pc) {
    pc.close();
    peerConnections.delete(peerId);
  }
  
  const audioElement = document.getElementById(`audio-${peerId}`);
  if (audioElement) {
    audioElement.remove();
  }
});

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

socket.on('roleAssigned', ({ role, isAlive, players, isGod, mode, allRoles }) => {
  currentRole = role;
  isPlayerAlive = true; // Always start as alive when role is assigned
  showScreen('game');
  
  // Display player name
  const playerNameSpan = document.getElementById('currentPlayerName');
  if (playerNameSpan) {
    playerNameSpan.textContent = currentPlayerName || 'You';
  }
  
  const roleSpan = document.getElementById('playerRole');
  if (role === 'god') {
    roleSpan.textContent = 'GOD';
    roleSpan.className = 'role-badge role-god';
  } else if (isGod) {
    roleSpan.textContent = 'GOD (' + role.toUpperCase() + ')';
    roleSpan.className = 'role-badge role-god';
  } else {
    roleSpan.textContent = role.toUpperCase();
    roleSpan.className = `role-badge role-${role}`;
  }
  
  // If God, store all roles data for inline display
  if (isGod && allRoles) {
    window.godRolesData = allRoles;
  } else {
    window.godRolesData = null;
  }
  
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
    
    // Show and initialize timer only if timeLimit is provided
    const timerDiv = document.getElementById('nightTimerDisplay');
    if (timerDiv) {
      if (timeLimit) {
        timerDiv.style.display = 'block';
        updateNightTimer();
      } else {
        timerDiv.style.display = 'none';
      }
    }
    
    document.getElementById('nightActionTitle').textContent = 
      phase === 'mafia' ? 'Choose a target to kill' :
      phase === 'doctor' ? 'Choose a target to save' :
      'Choose a target to investigate';
    
    const targetSelection = document.getElementById('targetSelection');
    targetSelection.innerHTML = '';
    
    // Add skip button for mafia
    if (phase === 'mafia') {
      const skipBtn = document.createElement('button');
      skipBtn.className = 'target-btn skip-btn';
      skipBtn.textContent = '⏭️ Skip (No Kill)';
      skipBtn.onclick = function() { selectTarget(null, phase, skipBtn); };
      targetSelection.appendChild(skipBtn);
    }
    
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
    let roleInfo = '';
    if (killedPlayer.isMafia) {
      roleInfo = ' They were a <strong>MAFIA</strong> 🔪';
    }
    resultsDiv.innerHTML = `<h3>Night Results</h3><p>💀 ${killedPlayer.name} was killed during the night!${roleInfo}</p>`;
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

function startVotingPhase(players, timeLimit = 180) {
  // Check if current player is alive
  if (!isPlayerAlive) {
    // Dead players can't vote
    document.getElementById('dayActions').style.display = 'none';
    document.getElementById('waitingPanel').style.display = 'block';
    document.querySelector('#waitingPanel p').textContent = '💀 You are dead. Spectating the voting...';
    return;
  }
  
  // Check if current player is God
  if (currentRole === 'god') {
    // God can't vote
    document.getElementById('dayActions').style.display = 'none';
    document.getElementById('waitingPanel').style.display = 'block';
    document.querySelector('#waitingPanel p').textContent = '👁️ God is spectating the voting...';
    return;
  }
  
  hasVoteLocked = false; // Reset vote lock status
  
  document.getElementById('currentPhase').textContent = 'DAY PHASE - VOTING';
  document.getElementById('gameMessage').textContent = 'Vote to eliminate someone!';
  document.getElementById('votingPanel').style.display = 'block';
  document.getElementById('endVotingBtn').style.display = 'block';
  document.getElementById('endVotingBtn').textContent = 'Lock In Vote';
  document.getElementById('endVotingBtn').disabled = false;
  
  // Start timer with configured time
  votingTimeRemaining = timeLimit;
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
  const timerDiv = document.getElementById('nightTimerDisplay');
  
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

socket.on('votingPhase', ({ players, timeLimit }) => {
  startVotingPhase(players, timeLimit);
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
  
  // Clear timers
  if (votingTimer) {
    clearInterval(votingTimer);
    votingTimer = null;
  }
  if (nightTimer) {
    clearInterval(nightTimer);
    nightTimer = null;
  }
});

socket.on('gameRestarted', ({ mode, config }) => {
  // Reset game state
  isPlayerAlive = true;
  selectedTarget = null;
  hasVoteLocked = false;
  
  // Clear timers
  if (votingTimer) {
    clearInterval(votingTimer);
    votingTimer = null;
  }
  if (nightTimer) {
    clearInterval(nightTimer);
    nightTimer = null;
  }
  
  // Re-enable buttons that may have been disabled
  document.querySelectorAll('.target-btn').forEach(btn => btn.disabled = false);
  document.getElementById('confirmActionBtn').disabled = false;
  document.getElementById('confirmActionBtn').style.display = 'none';
  document.getElementById('chatInput').disabled = false;
  
  // Restore config values if provided
  if (config) {
    document.getElementById('nightTimerInput').value = config.nightTimer || 60;
    document.getElementById('dayTimerInput').value = config.dayTimer || 180;
  }
  
  // Go back to waiting room
  showScreen('waitingRoom');
  document.getElementById('waitingMessage').style.display = 'block';
  document.getElementById('waitingMessage').textContent = 'Waiting for host to start the game...';
  
  addSystemMessage('Game has been restarted! Waiting for host to start...');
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
    
    // Get role info if God
    let roleInfo = '';
    if (window.godRolesData) {
      const playerRole = window.godRolesData.find(p => p.id === player.id);
      if (playerRole && playerRole.role !== 'god') {
        const roleIcon = {
          'mafia': '🔴',
          'police': '🔵',
          'doctor': '⚕️',
          'villager': '👤'
        };
        roleInfo = ` <span class="role-badge role-${playerRole.role}" style="font-size: 0.75em; padding: 2px 6px; margin-left: 4px;">${roleIcon[playerRole.role] || ''} ${playerRole.role.toUpperCase()}</span>`;
      }
    }
    
    div.innerHTML = `
      <span>${player.name} ${player.id === socket.id ? '(You)' : ''}${roleInfo}</span>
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
  
  // Emit action (allow null targetId for skip)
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
    if (targetId === null && btn.classList.contains('skip-btn')) {
      btn.classList.add('selected');
    } else if (btn.dataset && btn.dataset.targetId === targetId) {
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

let godMafiaTarget = null;
let godDoctorTarget = null;
let godPoliceTarget = null;

function showGodControlPanel(players, roles) {
  document.getElementById('nightActions').style.display = 'none';
  document.getElementById('dayActions').style.display = 'none';
  document.getElementById('waitingPanel').style.display = 'none';
  document.getElementById('godControlPanel').style.display = 'block';
  
  // Reset selections
  godMafiaTarget = null;
  godDoctorTarget = null;
  godPoliceTarget = null;
  
  // Populate Mafia selection
  const mafiaSelection = document.getElementById('godMafiaSelection');
  mafiaSelection.innerHTML = '';
  players.forEach(player => {
    const btn = document.createElement('button');
    btn.className = 'target-btn';
    btn.textContent = player.name;
    btn.onclick = function() {
      godMafiaTarget = player.id;
      socket.emit('mafiaKill', { groupId: currentGroupId, targetId: player.id });
      document.querySelectorAll('#godMafiaSelection .target-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    };
    mafiaSelection.appendChild(btn);
  });
  
  // Populate Doctor selection
  const doctorSelection = document.getElementById('godDoctorSelection');
  doctorSelection.innerHTML = '';
  players.forEach(player => {
    const btn = document.createElement('button');
    btn.className = 'target-btn';
    btn.textContent = player.name;
    btn.onclick = function() {
      godDoctorTarget = player.id;
      socket.emit('doctorSave', { groupId: currentGroupId, targetId: player.id });
      document.querySelectorAll('#godDoctorSelection .target-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    };
    doctorSelection.appendChild(btn);
  });
  
  // Populate Police selection
  const policeSelection = document.getElementById('godPoliceSelection');
  policeSelection.innerHTML = '';
  players.forEach(player => {
    const btn = document.createElement('button');
    btn.className = 'target-btn';
    btn.textContent = player.name;
    btn.onclick = function() {
      godPoliceTarget = player.id;
      socket.emit('policeCheck', { groupId: currentGroupId, targetId: player.id });
      document.querySelectorAll('#godPoliceSelection .target-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    };
    policeSelection.appendChild(btn);
  });
}

// God confirm button
document.getElementById('godConfirmBtn').addEventListener('click', () => {
  socket.emit('confirmNightAction', { groupId: currentGroupId });
  document.getElementById('godControlPanel').style.display = 'none';
  document.getElementById('waitingPanel').style.display = 'block';
  document.querySelector('#waitingPanel p').textContent = 'Processing night actions...';
});

