const guests = [];
let nextGuestId = 1;
let partyStarted = false;
let pendingPhoto = "";
let cameraStream = null;
let soundEnabled = true;
let audioContext = null;
let spinSoundIndex = 0;

const setupScreen = document.querySelector("#setup-screen");
const partyScreen = document.querySelector("#party-screen");
const guestForm = document.querySelector("#guest-form");
const nameInput = document.querySelector("#guest-name");
const presentsInput = document.querySelector("#present-count");
const formMessage = document.querySelector("#form-message");
const photoMessage = document.querySelector("#photo-message");
const photoInput = document.querySelector("#guest-photo");
const photoPreviewWrap = document.querySelector("#photo-preview-wrap");
const photoPreview = document.querySelector("#photo-preview");
const cameraButton = document.querySelector("#camera-button");
const cameraDialog = document.querySelector("#camera-dialog");
const cameraVideo = document.querySelector("#camera-video");
const cameraMessage = document.querySelector("#camera-message");
const capturePhotoButton = document.querySelector("#capture-photo");
const soundToggle = document.querySelector("#sound-toggle");
const guestList = document.querySelector("#guest-list");
const emptyState = document.querySelector("#empty-state");
const guestCount = document.querySelector("#guest-count");
const setupSummary = document.querySelector("#setup-summary");
const launchButton = document.querySelector("#launch-button");
const remainingCount = document.querySelector("#remaining-count");
const pickButton = document.querySelector("#pick-button");
const pickButtonLabel = document.querySelector(".pick-button-label");
const pickResult = document.querySelector("#pick-result");
const pickerCaption = document.querySelector("#picker-caption");
const partyGuestList = document.querySelector("#party-guest-list");
const backButton = document.querySelector("#back-button");
const storageWarning = document.querySelector("#storage-warning");
const storageKey = "fete-des-cadeaux:v1";
const initialResult = pickResult.cloneNode(true);
let lastPickedId = null;

function saveSession() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      guests, nextGuestId, partyStarted, soundEnabled, lastPickedId,
      draft: { name: nameInput.value, count: presentsInput.value, photo: pendingPhoto },
    }));
    storageWarning.hidden = true;
  } catch {
    storageWarning.textContent = "Modifications non enregistrées. Vérifiez le stockage du navigateur ou retirez des photos avant de recharger la page.";
    storageWarning.hidden = false;
  }
}

function restoreSession() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;
    const data = JSON.parse(raw);
    const validPhoto = value => typeof value === "string" &&
      (!value || value.startsWith("data:image/jpeg;base64,"));
    if (!Array.isArray(data.guests) || !data.guests.every(guest =>
      Number.isSafeInteger(guest.id) && guest.id > 0 && guest.id < data.nextGuestId &&
      typeof guest.name === "string" && validPhoto(guest.photo) &&
      Number.isInteger(guest.initialPresents) && guest.initialPresents >= 1 && guest.initialPresents <= 99 &&
      Number.isInteger(guest.presents) && guest.presents >= 0 && guest.presents <= guest.initialPresents
    ) || !Number.isSafeInteger(data.nextGuestId) || data.nextGuestId < 1 ||
      typeof data.draft.name !== "string" || typeof data.draft.count !== "string" ||
      !validPhoto(data.draft.photo)) throw new Error("Session invalide");

    guests.push(...data.guests);
    nextGuestId = data.nextGuestId;
    partyStarted = data.partyStarted === true && guests.length > 0;
    soundEnabled = data.soundEnabled !== false;
    lastPickedId = data.lastPickedId;
    nameInput.value = data.draft.name;
    presentsInput.value = data.draft.count;
    pendingPhoto = data.draft.photo;
    if (pendingPhoto) showPhotoPreview();
  } catch {
    storageWarning.textContent = "Impossible de charger la partie enregistrée dans ce navigateur.";
    storageWarning.hidden = false;
  }
}

nameInput.addEventListener("input", saveSession);
presentsInput.addEventListener("input", saveSession);

guestForm.addEventListener("submit", (event) => {
  event.preventDefault();
  formMessage.textContent = "";

  const name = nameInput.value.trim();
  const presentCount = Number(presentsInput.value);
  if (!name) {
    formMessage.textContent = "Veuillez saisir le nom de l'invité.";
    nameInput.focus();
    return;
  }
  if (!Number.isInteger(presentCount) || presentCount < 1 || presentCount > 99) {
    formMessage.textContent = "Indiquez un nombre de cadeaux entre 1 et 99.";
    presentsInput.focus();
    return;
  }

  guests.push({
    id: nextGuestId++,
    name,
    presents: presentCount,
    initialPresents: presentCount,
    photo: pendingPhoto,
  });
  nameInput.value = "";
  presentsInput.value = "1";
  pendingPhoto = "";
  photoInput.value = "";
  photoPreview.removeAttribute("src");
  photoPreviewWrap.hidden = true;
  photoMessage.textContent = "";
  renderSetup();
  guestList.scrollTop = guestList.scrollHeight;
  saveSession();
  if (window.matchMedia("(pointer: coarse)").matches) {
    nameInput.blur();
    presentsInput.blur();
  } else {
    nameInput.focus();
  }
});

photoInput.addEventListener("change", async () => {
  const [file] = photoInput.files;
  if (!file) return;
  photoMessage.textContent = "";

  if (!file.type.startsWith("image/")) {
    photoMessage.textContent = "Choisissez un fichier image pour la photo.";
    photoInput.value = "";
    return;
  }
  if (file.size > 8 * 1024 * 1024) {
    photoMessage.textContent = "Cette photo dépasse 8 Mo. Choisissez une image plus légère.";
    photoInput.value = "";
    return;
  }

  try {
    pendingPhoto = await compressPhoto(file);
    showPhotoPreview();
    saveSession();
  } catch (error) {
    console.error("Impossible de lire la photo sélectionnée.", error);
    photoMessage.textContent = "Cette image n'a pas pu être lue. Essayez un autre fichier.";
    photoInput.value = "";
  }
});

document.querySelector("#remove-photo").addEventListener("click", () => {
  pendingPhoto = "";
  saveSession();
  photoInput.value = "";
  photoPreview.removeAttribute("src");
  photoPreviewWrap.hidden = true;
  photoMessage.textContent = "";
});

cameraButton.addEventListener("click", async () => {
  photoMessage.textContent = "";
  cameraMessage.textContent = "Placez-vous dans le cadre et souriez !";

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    photoMessage.textContent = "La caméra n'est pas disponible ici. Vous pouvez choisir une photo à la place.";
    return;
  }

  cameraDialog.showModal();
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" },
      audio: false,
    });
  } catch (error) {
    console.error("L'accès à la caméra a échoué.", error);
    cameraDialog.close();
    photoMessage.textContent = getCameraErrorMessage(error);
    return;
  }

  cameraVideo.srcObject = cameraStream;
  try {
    await cameraVideo.play();
    capturePhotoButton.disabled = false;
  } catch (error) {
    console.error("L'aperçu de la caméra n'a pas pu démarrer.", error);
    cameraMessage.textContent = "L'aperçu ne démarre pas. Fermez cette fenêtre et choisissez une photo.";
  }
});

document.querySelector("#close-camera").addEventListener("click", () => cameraDialog.close());
document.querySelector("#cancel-camera").addEventListener("click", () => cameraDialog.close());
cameraDialog.addEventListener("close", stopCamera);

capturePhotoButton.addEventListener("click", () => {
  if (!cameraVideo.videoWidth || !cameraVideo.videoHeight) {
    cameraMessage.textContent = "La caméra n'est pas encore prête. Réessayez dans un instant.";
    return;
  }

  const scale = Math.min(1, 640 / Math.max(cameraVideo.videoWidth, cameraVideo.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cameraVideo.videoWidth * scale);
  canvas.height = Math.round(cameraVideo.videoHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) {
    cameraMessage.textContent = "La photo n'a pas pu être capturée. Choisissez une photo à la place.";
    return;
  }

  context.drawImage(cameraVideo, 0, 0, canvas.width, canvas.height);
  pendingPhoto = canvas.toDataURL("image/jpeg", 0.82);
  showPhotoPreview();
  saveSession();
  cameraDialog.close();
});

soundToggle.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  saveSession();
  renderSoundToggle();
  if (soundEnabled) prepareAudio();
});

guestList.addEventListener("click", (event) => {
  const removeButton = event.target.closest("[data-remove-guest]");
  if (!removeButton) return;
  const guestIndex = guests.findIndex((guest) => guest.id === Number(removeButton.dataset.removeGuest));
  if (guestIndex !== -1) guests.splice(guestIndex, 1);
  saveSession();
  renderSetup();
});

launchButton.addEventListener("click", () => {
  if (!guests.length) return;
  partyStarted = true;
  saveSession();
  setupScreen.hidden = true;
  partyScreen.hidden = false;
  renderParty();
  pickButton.focus();
});

pickButton.addEventListener("click", async () => {
  const eligibleGuests = guests.filter((guest) => guest.presents > 0);
  if (!eligibleGuests.length || pickButton.disabled) return;

  pickButton.disabled = true;
  backButton.disabled = true;
  pickButton.classList.add("spinning");
  pickButtonLabel.textContent = "Ça tourne…";
  pickButton.setAttribute("aria-label", "Tirage au sort en cours");
  pickResult.setAttribute("aria-live", "off");
  pickResult.setAttribute("aria-busy", "true");
  pickerCaption.textContent = "Le Père Noël mélange les noms…";
  await prepareAudio();
  playNotes([659, 784], 0.12);
  spinSoundIndex = 0;
  const spinDuration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 500 : 2900;
  const spinStartedAt = performance.now();
  let elapsed = 0;

  while (elapsed < spinDuration) {
    const progress = elapsed / spinDuration;
    const guestOnDisplay = eligibleGuests[Math.floor(Math.random() * eligibleGuests.length)];
    showPickedGuest(guestOnDisplay, "Le sort est en train de tomber…", true);
    if (spinSoundIndex % 3 === 0) {
      playNotes([[523, 659, 784, 659, 880, 784][spinSoundIndex % 6]], 0);
    }
    spinSoundIndex += 1;
    const delay = 60 + progress ** 3 * 480;
    await new Promise((resolve) => window.setTimeout(resolve, delay));
    elapsed = performance.now() - spinStartedAt;
  }

  const pickedGuest = eligibleGuests[Math.floor(Math.random() * eligibleGuests.length)];
  pickedGuest.presents -= 1;
  lastPickedId = pickedGuest.id;
  saveSession();
  backButton.disabled = false;
  renderParty();
  pickButton.classList.remove("spinning");
  pickResult.setAttribute("aria-live", "polite");
  pickResult.removeAttribute("aria-busy");
  pickButton.removeAttribute("aria-label");
  pickerCaption.textContent = "Chaque invité avec des cadeaux a la même chance.";
  playNotes([784, 988, 1175], 0.12);
  showLastResult(pickedGuest);
  pickButton.focus();
});

function showLastResult(pickedGuest) {
  showPickedGuest(
    pickedGuest,
    guests.every((guest) => guest.presents === 0)
      ? "Joyeux Noël ! Tous les cadeaux ont été ouverts."
      : pickedGuest.presents > 0
        ? "À toi d'ouvrir un cadeau !"
        : "C'était ton dernier cadeau !",
    false,
  );
}

backButton.addEventListener("click", () => {
  if (partyStarted && guests.some((guest) => guest.presents < Number(guest.initialPresents))) {
    const shouldReset = window.confirm("Revenir à la liste réinitialisera les cadeaux déjà ouverts. Continuer ?");
    if (!shouldReset) return;
    guests.forEach((guest) => {
      guest.presents = guest.initialPresents;
    });
  }
  partyStarted = false;
  lastPickedId = null;
  pickResult.replaceChildren(...initialResult.cloneNode(true).childNodes);
  saveSession();
  setupScreen.hidden = false;
  partyScreen.hidden = true;
  renderSetup();
  if (!window.matchMedia("(pointer: coarse)").matches) nameInput.focus();
});

function renderSetup() {
  guestList.replaceChildren();
  emptyState.hidden = guests.length > 0;
  guestCount.textContent = `${guests.length} ${guests.length === 1 ? "invité" : "invités"}`;

  const totalPresents = guests.reduce((total, guest) => total + guest.presents, 0);
  setupSummary.textContent = guests.length
    ? `${guests.length} ${guests.length === 1 ? "invité" : "invités"} · ${totalPresents} ${totalPresents === 1 ? "cadeau prêt" : "cadeaux prêts"}`
    : "Ajoutez au moins un invité pour commencer.";
  launchButton.disabled = guests.length === 0;

  guests.forEach((guest) => {
    const row = document.createElement("li");
    row.className = "guest-row";
    const info = document.createElement("div");
    info.className = "guest-info";
    const avatar = document.createElement("span");
    avatar.className = "guest-avatar";
    avatar.setAttribute("aria-hidden", "true");
    if (guest.photo) {
      const avatarPhoto = document.createElement("img");
      avatarPhoto.src = guest.photo;
      avatarPhoto.alt = "";
      avatar.append(avatarPhoto);
    } else {
      avatar.textContent = guest.name.charAt(0).toUpperCase();
    }
    const name = document.createElement("span");
    name.className = "guest-name";
    name.textContent = guest.name;
    info.append(avatar, name);

    const actions = document.createElement("div");
    actions.className = "guest-actions";
    const count = document.createElement("span");
    count.className = "guest-count";
    count.textContent = `${guest.presents} ${guest.presents === 1 ? "cadeau" : "cadeaux"}`;
    const removeButton = document.createElement("button");
    removeButton.className = "remove-guest";
    removeButton.type = "button";
    removeButton.dataset.removeGuest = String(guest.id);
    removeButton.setAttribute("aria-label", `Retirer ${guest.name}`);
    const removeIcon = document.createElement("i");
    removeIcon.className = "bi bi-x-lg";
    removeIcon.setAttribute("aria-hidden", "true");
    removeButton.append(removeIcon);
    actions.append(count, removeButton);
    row.append(info, actions);
    guestList.append(row);
  });
}

function renderParty() {
  const eligibleGuests = guests.filter((guest) => guest.presents > 0);
  const totalRemaining = eligibleGuests.reduce((total, guest) => total + guest.presents, 0);
  remainingCount.textContent = `${totalRemaining} ${totalRemaining === 1 ? "cadeau restant" : "cadeaux restants"}`;
  partyGuestList.replaceChildren();

  eligibleGuests.forEach((guest) => {
    const chip = document.createElement("li");
    chip.className = "party-guest-chip";
    if (guest.photo) {
      const chipPhoto = document.createElement("img");
      chipPhoto.className = "chip-photo";
      chipPhoto.src = guest.photo;
      chipPhoto.alt = "";
      chip.append(chipPhoto);
    } else {
      const chipInitial = document.createElement("span");
      chipInitial.className = "chip-initial";
      chipInitial.textContent = guest.name.charAt(0).toUpperCase();
      chip.append(chipInitial);
    }
    chip.append(document.createTextNode(guest.name));
    const count = document.createElement("strong");
    count.textContent = String(guest.presents);
    chip.append(count);
    partyGuestList.append(chip);
  });

  if (totalRemaining === 0) {
    pickButton.disabled = true;
    pickButtonLabel.textContent = "C'est terminé !";
    return;
  }

  pickButton.disabled = false;
  pickButtonLabel.textContent = "Tirer au sort";
}

function showPickedGuest(guest, detailText, isSpinning) {
  pickResult.replaceChildren();
  if (guest.photo) {
    const photo = document.createElement("img");
    photo.className = `result-photo${isSpinning ? " photo-ticker" : " photo-reveal"}`;
    photo.src = guest.photo;
    photo.alt = "";
    photo.setAttribute("aria-hidden", "true");
    pickResult.append(photo);
  } else {
    const gift = document.createElement("span");
    gift.className = "result-gift";
    gift.setAttribute("aria-hidden", "true");
    const giftIcon = document.createElement("i");
    giftIcon.className = "bi bi-gift-fill";
    gift.append(giftIcon);
    pickResult.append(gift);
  }
  const name = document.createElement("span");
  name.className = "result-name";
  name.textContent = guest.name;
  name.classList.add(isSpinning ? "name-ticker" : "name-reveal");
  const detail = document.createElement("span");
  detail.className = "result-detail";
  detail.textContent = detailText;
  pickResult.append(name, detail);
}

function showPhotoPreview() {
  photoPreview.src = pendingPhoto;
  photoPreviewWrap.hidden = false;
  photoMessage.textContent = "Photo ajoutée. Elle ne quittera pas cet appareil.";
}

async function compressPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Impossible de préparer le canevas de la photo.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  cameraVideo.srcObject = null;
  capturePhotoButton.disabled = true;
}

function getCameraErrorMessage(error) {
  if (error.name === "NotAllowedError" || error.name === "SecurityError") {
    return "L'accès à la caméra a été refusé. Autorisez-la dans votre navigateur ou choisissez une photo.";
  }
  if (error.name === "NotFoundError" || error.name === "OverconstrainedError") {
    return "Aucune caméra compatible n'a été trouvée. Vous pouvez choisir une photo à la place.";
  }
  if (error.name === "NotReadableError") {
    return "La caméra est déjà utilisée par une autre application. Fermez-la ou choisissez une photo.";
  }
  return "La caméra n'a pas pu démarrer. Vous pouvez choisir une photo à la place.";
}

async function prepareAudio() {
  if (!soundEnabled) return false;
  if (!window.AudioContext) {
    soundEnabled = false;
    renderSoundToggle();
    pickerCaption.textContent = "Le son n'est pas disponible dans ce navigateur.";
    return false;
  }
  if (!audioContext) audioContext = new window.AudioContext();
  if (audioContext.state === "suspended") {
    try {
      await audioContext.resume();
    } catch (error) {
      console.error("La lecture du son de Noël a échoué.", error);
      soundEnabled = false;
      renderSoundToggle();
      pickerCaption.textContent = "Le son n'a pas pu être activé. Vous pouvez continuer sans son.";
      return false;
    }
  }
  return true;
}

function playNotes(frequencies, spacing) {
  if (!soundEnabled || !audioContext || audioContext.state !== "running") return;
  const startedAt = audioContext.currentTime;
  frequencies.forEach((frequency, index) => {
    const oscillator = audioContext.createOscillator();
    const overtone = audioContext.createOscillator();
    const volume = audioContext.createGain();
    const overtoneVolume = audioContext.createGain();
    const noteStart = startedAt + index * spacing;
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    overtone.type = "sine";
    overtone.frequency.value = frequency * 2.01;
    volume.gain.setValueAtTime(0.0001, noteStart);
    volume.gain.exponentialRampToValueAtTime(0.12, noteStart + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.38);
    overtoneVolume.gain.setValueAtTime(0.0001, noteStart);
    overtoneVolume.gain.exponentialRampToValueAtTime(0.035, noteStart + 0.015);
    overtoneVolume.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.25);
    oscillator.connect(volume);
    overtone.connect(overtoneVolume);
    volume.connect(audioContext.destination);
    overtoneVolume.connect(audioContext.destination);
    oscillator.start(noteStart);
    overtone.start(noteStart);
    oscillator.stop(noteStart + 0.4);
    overtone.stop(noteStart + 0.27);
  });
}

function renderSoundToggle() {
  soundToggle.setAttribute("aria-pressed", String(soundEnabled));
  soundToggle.replaceChildren();
  const icon = document.createElement("i");
  icon.className = `bi ${soundEnabled ? "bi-volume-up-fill" : "bi-volume-mute-fill"}`;
  icon.setAttribute("aria-hidden", "true");
  soundToggle.append(icon, document.createTextNode(soundEnabled ? " Son : activé" : " Son : coupé"));
}

restoreSession();
renderSoundToggle();
renderSetup();
if (partyStarted) {
  setupScreen.hidden = true;
  partyScreen.hidden = false;
  renderParty();
  const lastPicked = guests.find(guest => guest.id === lastPickedId);
  if (lastPicked) showLastResult(lastPicked);
}
