// app-media.js：base64 轉換、頭像／標籤／紀錄的讀寫、頭像裁切。由 index.html 依序載入（第 3／7 個，接在內嵌腳本之後）；從 index.html 主內嵌腳本原樣搬出（WO-07／PO-54）。
window.toggleDiagnosticsCollapse = function() {
      const content = document.getElementById('diagnosticsContent');
      const icon = document.getElementById('diagToggleIcon');
      const text = document.getElementById('diagToggleText');
      const isHidden = content.classList.contains('hidden');
      if (isHidden) {
        content.classList.remove('hidden');
        icon.textContent = '▲';
        text.textContent = '收合診斷面板';
      } else {
        content.classList.add('hidden');
        icon.textContent = '▼';
        text.textContent = '展開診斷面板';
      }
    };


    function utf8ToBase64(str) {
      const bytes = new TextEncoder().encode(str);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    }
    function base64ToUtf8(base64) {
      const binary = atob(base64.replace(/\s/g, ''));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }


    // A photo is kept and shown only when it is an image data URL; a web address, script or page is dropped (V-58).
    function isImageAvatar(value) {
      return typeof value === 'string' && /^data:image\//.test(value);
    }
    function imageAvatarsOnly(map) {
      return Object.fromEntries(Object.entries(map).filter(([, value]) => isImageAvatar(value)));
    }
    async function loadAvatarsFromGitHub() {
      return loadDatabaseSource(AVATARS_FILE_PATH, 'rebas_player_avatars', (content, source) => {
        if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('Invalid avatars');
        playerAvatars = imageAvatarsOnly(source === 'cloud' ? content : { ...playerAvatars, ...content });
      }, sha => { currentAvatarsSha = sha; });
    }


    async function commitAvatarsToGitHub(updatedAvatars, commitMessage = "update: sync player avatars via portal") {
      setStatusBadge('雲端：正在同步球員頭像...', 'pending');


      try {
        const result = await commitJsonFile(AVATARS_FILE_PATH, updatedAvatars, commitMessage);
        currentAvatarsSha = result.sha;
        playerAvatars = result.data;
        localCache.set('rebas_player_avatars', JSON.stringify(playerAvatars));


        setStatusBadge('[連線正常] 頭像已即時同步', 'success');


        renderAll();
        return true;
      } catch (err) {
        setStatusBadge(`[寫入失敗] 頭像同步失敗: ${err.message}`, 'error');
        showToast(`頭像寫入雲端失敗：${err.message}`, 'error');
        return false;
      }
    }


    async function loadTagsFromGitHub() {
      return loadDatabaseSource(TAGS_FILE_PATH, 'rebas_player_tags', (content, source) => {
        if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('Invalid tags');
        playerTags = source === 'cloud' ? content : { ...playerTags, ...content };
      }, sha => { currentTagsSha = sha; });
    }


    async function commitTagsToGitHub(updatedTags, commitMessage = "update: sync player tags via portal") {
      setStatusBadge('雲端：正在同步隊內標籤...', 'pending');


      try {
        const result = await commitJsonFile(TAGS_FILE_PATH, updatedTags, commitMessage);
        currentTagsSha = result.sha;
        playerTags = result.data;
        storeLocal('rebas_player_tags', JSON.stringify(playerTags));


        setStatusBadge('[連線正常] 標籤已即時同步', 'success');


        const agg = getAggregatedStats(getFilteredLogs());
        renderPlayerProfile(agg);
        return true;
      } catch (err) {
        setStatusBadge(`[寫入失敗] 標籤同步失敗: ${err.message}`, 'error');
        showToast(`標籤寫入雲端失敗：${err.message}`, 'error');
        return false;
      }
    }


    window.addPlayerTag = async function(playerName) {
      const currentList = playerTags[playerName] || [];
      if (currentList.length >= 3) {
        showToast(`球員「${playerName}」的標籤配額已達 3 個上限！若要新增請先移除現有標籤。`, 'error');
        return;
      }
      const values = await askFormDialog({
        title: `新增「${playerName}」的標籤`,
        note: `隊內綽號、娛樂稱號或備註，限 8 字（目前已用 ${currentList.length}/3）。`,
        fields: [{ label: '標籤', required: true, maxLength: 8 }],
        submitLabel: '新增標籤'
      });
      const newTag = values && values[0];
      if (!newTag || !newTag.trim()) return;
      const cleanTag = newTag.trim().slice(0, 8);
      if (rejectUnsafeText(cleanTag)) return;
      if (currentList.includes(cleanTag)) {
        showToast('已有相同的標籤存在！', 'error');
        return;
      }
      playerTags[playerName] = [...currentList, cleanTag];
      storeLocal('rebas_player_tags', JSON.stringify(playerTags));
      const anaAgg = getAnalysisAgg();
      renderPlayerProfile(anaAgg);
      await commitTagsToGitHub(playerTags, `feat: add nickname tag "${cleanTag}" for ${playerName}`);
    };


    window.removePlayerTag = async function(playerName, tagIndex) {
      const currentList = playerTags[playerName] || [];
      const targetTag = currentList[tagIndex];
      if (!await askConfirm(`移除「${targetTag}」？`, `${playerName} 的這個標籤會拿掉，之後可以再加。`, '移除標籤')) return;
      currentList.splice(tagIndex, 1);
      if (currentList.length === 0) {
        delete playerTags[playerName];
      } else {
        playerTags[playerName] = currentList;
      }
      storeLocal('rebas_player_tags', JSON.stringify(playerTags));
      const anaAgg = getAnalysisAgg();
      renderPlayerProfile(anaAgg);
      await commitTagsToGitHub(playerTags, `delete: remove tag "${targetTag}" for ${playerName}`);
    };


    window.loadLogsFromGitHub = loadLogsFromGitHub;
    async function loadLogsFromGitHub() {
      // First read only: until it ends, an empty view says it is loading, not that there is no record.
      if (window.flFirstLoad === undefined) window.flFirstLoad = true;
      setStatusBadge('雲端資料庫：連線同步中...', 'pending');
      const names = ['頭像', '標籤', '守位', '賽事', '支援名冊', '日誌', '名冊資料'];
      const results = await Promise.allSettled([
        loadAvatarsFromGitHub(), loadTagsFromGitHub(), loadDefenseFromGitHub(),
        loadGamesFromGitHub(), loadGuestsFromGitHub(),
        loadDatabaseSource(DATA_FILE_PATH, 'rebas_logs', content => {
          if (!Array.isArray(content)) throw new Error('Invalid logs');
          allLogs = window.allLogs = content;
        }, sha => { currentFileSha = sha; }), PlayerHealthStore.load()
      ]);
      const sources = results.map(r => r.status === 'fulfilled' ? r.value : 'failed');
      if (sources[5] === 'failed' && (!allLogs || !allLogs.length)) {
        allLogs = window.allLogs = JSON.parse(JSON.stringify(baseline2025Logs));
      }
      syncJerseyMaps();
      syncAllGamesToTeamLogs();
      if (!attendanceEdited) attendanceInitialized = false;
      syncJerseyMaps();
      if (allLogs.length > 0 && !selectedPlayerName) selectedPlayerName = allLogs[0].name;
      updateDhRuleButtons();
      const fallback = sources.flatMap((source, i) => source === 'cloud' || source === 'missing' ? [] : [`${names[i]}：${source === 'failed' ? '載入失敗，保留本機／預設資料' : source === 'cache' ? '使用本機快取' : '使用網站備援資料'}`]);
      if (!fallback.length) {
        setStatusBadge(`[連線正常] 雲端已同步 (${allLogs.length} 筆)`, 'success');
        window.flStale?.(false);
      } else {
        setStatusBadge(`[部分同步／備援] 部分資料未取得最新雲端版本：${fallback.join('；')} (${allLogs.length} 筆)`, 'warning');
        const online = !(typeof navigator !== 'undefined' && navigator.onLine === false);
        if (online && cloudReadTimeoutMs === CLOUD_READ_TIMEOUT_MS && sources.some(s => s === 'static' || s === 'cache')) setTimeout(retryCloudRead, 0);
        else window.flStale?.(true);
      }
      window.flFirstLoad = false;
      window.flFirstData?.(false); // before the draw: an error in it must not leave the pages covered
      renderAll();
      // 只有雲端讀取正常時才檢查舊版頁面寫到 main 的資料；併入後重新載入，讓畫面與雲端一致。
      if (!fallback.length && await mergeLegacyMainWrites()) {
        showToast('已將舊版頁面寫入的資料合併進雲端資料庫');
        await loadLogsFromGitHub();
      }
    }

    window.manualRefresh = function() {
      loadLogsFromGitHub();
    };


    async function commitLogsToGitHub(updatedLogs, commitMessage = "update: sync match logs via portal") {
      setStatusBadge('正在寫入雲端資料庫...', 'pending');


      try {
        const result = await commitJsonFile(DATA_FILE_PATH, updatedLogs, commitMessage, l => l.id);
        currentFileSha = result.sha;
        allLogs = result.data;
        if (result.merged) localCache.set('rebas_logs', JSON.stringify(allLogs));
        syncJerseyMaps();


        setStatusBadge(`[連線正常] 雲端已即時同步 (${String(currentFileSha || '').substring(0,7)})`, 'success');


        renderAll();
        return true;
      } catch (err) {
        setStatusBadge(`[寫入失敗] 雲端寫入失敗: ${err.message}`, 'error');
        showToast(`寫入雲端失敗：${err.message}`, 'error');
        return false;
      }
    }


    // Each photo is turned into one short blob: URL and reused, instead of repeating ~11 KB of base64 per <img> on every render.
    const avatarUrlCache = new Map();
    function avatarSrc(data) {
      if (!/^data:/.test(data)) return data;
      let url = avatarUrlCache.get(data);
      if (url) return url;
      try {
        const comma = data.indexOf(',');
        const mime = (data.slice(0, comma).match(/^data:([^;,]+)/) || [])[1] || 'image/jpeg';
        const binary = atob(data.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      } catch (e) {
        return data;
      }
      // Drop URLs of photos that were replaced or cleared.
      if (avatarUrlCache.size > Object.keys(playerAvatars).length + 8) {
        const live = new Set(Object.values(playerAvatars));
        for (const [key, value] of avatarUrlCache) if (!live.has(key)) { URL.revokeObjectURL(value); avatarUrlCache.delete(key); }
      }
      avatarUrlCache.set(data, url);
      return url;
    }

    function renderAvatarElement(name, sizeClass = 'w-10 h-10 text-sm') {
      const avatarData = playerAvatars[name];
      if (isImageAvatar(avatarData)) {
        return `<img src="${escHtml(avatarSrc(avatarData))}" alt="${escHtml(name)}" class="${sizeClass} rounded-full object-cover border-2 border-sky-400/80 shadow-md shrink-0 transition duration-150">`;
      }
      const char = name ? name.substring(0, 1) : '航';
      return `
        <div class="${sizeClass} rounded-full bg-gradient-to-br from-sky-600 via-indigo-700 to-slate-900 border-2 border-sky-400/60 text-white font-black flex items-center justify-center shadow-md shrink-0 select-none tracking-tight">
          ${escHtml(char)}
        </div>
      `;
    }


    function openCropper(imageSource, targetPlayer) {
      cropTargetPlayer = targetPlayer;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        activeCropImage = img;
        const minDim = Math.min(img.width, img.height);
        cropBaseScale = CROP_DIAMETER / minDim;
        cropScale = 1.0;
        cropOffsetX = 0;
        cropOffsetY = 0;
        cropRotation = 0;
        document.getElementById('zoomSlider').value = 1.0;
        document.getElementById('zoomDisplay').textContent = '1.0x';
        document.getElementById('cropModal').classList.remove('hidden');
        drawCropCanvas();
      };
      img.src = imageSource;
    }


    window.closeCropperModal = function() {
      document.getElementById('cropModal').classList.add('hidden');
      activeCropImage = null;
    };


    window.rotateCropImage = function() {
      cropRotation = (cropRotation + 90) % 360;
      drawCropCanvas();
    };


    window.resetCropTransform = function() {
      cropScale = 1.0;
      cropOffsetX = 0;
      cropOffsetY = 0;
      cropRotation = 0;
      document.getElementById('zoomSlider').value = 1.0;
      document.getElementById('zoomDisplay').textContent = '1.0x';
      drawCropCanvas();
    };


    function drawCropCanvas() {
      if (!activeCropImage) return;
      const canvas = document.getElementById('cropCanvas');
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, CROP_CANVAS_SIZE, CROP_CANVAS_SIZE);


      ctx.save();
      ctx.translate(CROP_CENTER + cropOffsetX, CROP_CENTER + cropOffsetY);
      ctx.rotate((cropRotation * Math.PI) / 180);
      const totalScale = cropBaseScale * cropScale;
      ctx.scale(totalScale, totalScale);
      ctx.drawImage(activeCropImage, -activeCropImage.width / 2, -activeCropImage.height / 2);
      ctx.restore();


      ctx.save();
      ctx.fillStyle = 'rgba(7, 10, 18, 0.85)';
      ctx.beginPath();
      ctx.rect(0, 0, CROP_CANVAS_SIZE, CROP_CANVAS_SIZE);
      ctx.arc(CROP_CENTER, CROP_CENTER, CROP_RADIUS, 0, Math.PI * 2, true);
      ctx.fill('evenodd');


      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(CROP_CENTER, CROP_CENTER, CROP_RADIUS, 0, Math.PI * 2);
      ctx.stroke();


      ctx.beginPath();
      ctx.arc(CROP_CENTER, CROP_CENTER, CROP_RADIUS, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const step = CROP_DIAMETER / 3;
      const startX = CROP_CENTER - CROP_RADIUS;
      ctx.moveTo(startX + step, 0); ctx.lineTo(startX + step, CROP_CANVAS_SIZE);
      ctx.moveTo(startX + step * 2, 0); ctx.lineTo(startX + step * 2, CROP_CANVAS_SIZE);
      ctx.moveTo(0, startX + step); ctx.lineTo(CROP_CANVAS_SIZE, startX + step);
      ctx.moveTo(0, startX + step * 2); ctx.lineTo(CROP_CANVAS_SIZE, startX + step * 2);
      ctx.stroke();
      ctx.restore();
    }


    const cropCanvas = document.getElementById('cropCanvas');


    cropCanvas.addEventListener('mousedown', (e) => {
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragStartOffsetX = cropOffsetX;
      dragStartOffsetY = cropOffsetY;
    });


    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      cropOffsetX = dragStartOffsetX + (e.clientX - dragStartX);
      cropOffsetY = dragStartOffsetY + (e.clientY - dragStartY);
      drawCropCanvas();
    });


    window.addEventListener('mouseup', () => { isDragging = false; });


    cropCanvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        isDragging = true;
        dragStartX = e.touches[0].clientX;
        dragStartY = e.touches[0].clientY;
        dragStartOffsetX = cropOffsetX;
        dragStartOffsetY = cropOffsetY;
      }
    }, { passive: false });


    cropCanvas.addEventListener('touchmove', (e) => {
      if (!isDragging || e.touches.length !== 1) return;
      e.preventDefault();
      cropOffsetX = dragStartOffsetX + (e.touches[0].clientX - dragStartX);
      cropOffsetY = dragStartOffsetY + (e.touches[0].clientY - dragStartY);
      drawCropCanvas();
    }, { passive: false });


    cropCanvas.addEventListener('touchend', () => { isDragging = false; });


    cropCanvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.05 : -0.05;
      const newScale = Math.min(3, Math.max(1, cropScale + delta));
      cropScale = newScale;
      document.getElementById('zoomSlider').value = newScale;
      document.getElementById('zoomDisplay').textContent = `${newScale.toFixed(2)}x`;
      drawCropCanvas();
    }, { passive: false });


    document.getElementById('zoomSlider').addEventListener('input', (e) => {
      cropScale = parseFloat(e.target.value);
      document.getElementById('zoomDisplay').textContent = `${cropScale.toFixed(2)}x`;
      drawCropCanvas();
    });


    window.confirmCropAndSave = async function() {
      if (!activeCropImage) return;


      const offCanvas = document.createElement('canvas');
      offCanvas.width = CROP_CANVAS_SIZE;
      offCanvas.height = CROP_CANVAS_SIZE;
      const offCtx = offCanvas.getContext('2d');


      offCtx.translate(CROP_CENTER + cropOffsetX, CROP_CENTER + cropOffsetY);
      offCtx.rotate((cropRotation * Math.PI) / 180);
      const totalScale = cropBaseScale * cropScale;
      offCtx.scale(totalScale, totalScale);
      offCtx.drawImage(activeCropImage, -activeCropImage.width / 2, -activeCropImage.height / 2);


      const outCanvas = document.createElement('canvas');
      const outSize = 320; // 升級為 320px 高解析度，確保手機與電腦大頭貼極度清晰！
      outCanvas.width = outSize;
      outCanvas.height = outSize;
      const outCtx = outCanvas.getContext('2d');


      const sourceLeft = CROP_CENTER - CROP_RADIUS;
      const sourceTop = CROP_CENTER - CROP_RADIUS;


      outCtx.drawImage(offCanvas, sourceLeft, sourceTop, CROP_DIAMETER, CROP_DIAMETER, 0, 0, outSize, outSize);


      const targetPlayer = cropTargetPlayer;
      const newAvatarData = outCanvas.toDataURL('image/jpeg', 0.85);


      closeCropperModal();


      playerAvatars[targetPlayer] = newAvatarData;
      localCache.set('rebas_player_avatars', JSON.stringify(playerAvatars));
      renderAll();


      await commitAvatarsToGitHub(playerAvatars, `feat: update avatar for ${targetPlayer}`);
    };


    window.triggerAvatarUpload = function() {
      let input = document.getElementById('hiddenAvatarInput');
      if (!input) {
        input = document.createElement('input');
        input.type = 'file';
        input.id = 'hiddenAvatarInput';
        input.accept = 'image/*';
        input.className = 'hidden';
        document.body.appendChild(input);
        input.addEventListener('change', handleAvatarFileChange);
      }
      input.click();
    };

    function handleAvatarFileChange(e) {
      if (e.target.files && e.target.files.length > 0) {
        const file = e.target.files[0];
        const reader = new FileReader();
        reader.onload = (event) => {
          openCropper(event.target.result, selectedPlayerName);
        };
        reader.readAsDataURL(file);
        e.target.value = '';
      }
    }

    const hiddenAvatarInput = document.getElementById('hiddenAvatarInput');
    if (hiddenAvatarInput) {
      hiddenAvatarInput.addEventListener('change', handleAvatarFileChange);
    }


    // 頭像選單（相機鈕）：換照片、清除頭像（clearAvatar 會先確認）。選單掛在 body 上，避免被玻璃卡片裁切。
    window.openAvatarMenu = (button, name) => {
      const open = document.querySelector('.pf-avatar-menu');
      if (open) { open._close(); if (open._button === button) return; }
      const menu = document.createElement('div');
      menu.className = 'pf-avatar-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('aria-label', '頭像選項');
      menu.innerHTML = '<button type="button" role="menuitem" data-act="upload">換照片</button>'
        + (playerAvatars[name] ? '<button type="button" role="menuitem" data-act="clear" class="is-danger">清除頭像</button>' : '');
      document.body.append(menu);
      const box = button.getBoundingClientRect();
      menu.style.top = `${Math.max(8, Math.min(box.bottom + 6, innerHeight - menu.offsetHeight - 8))}px`;
      menu.style.left = `${Math.max(8, Math.min(box.left, innerWidth - menu.offsetWidth - 8))}px`;
      button.setAttribute('aria-expanded', 'true');
      const outside = event => { if (!menu.contains(event.target) && !button.contains(event.target)) close(); };
      const keys = event => { if (event.key === 'Escape') { close(); button.focus(); } };
      function close() {
        menu.remove();
        button.setAttribute('aria-expanded', 'false');
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('keydown', keys, true);
        window.removeEventListener('scroll', close, true);
      }
      menu._close = close; menu._button = button;
      menu.addEventListener('click', event => {
        const item = event.target.closest('[data-act]');
        if (!item) return;
        close();
        if (item.dataset.act === 'upload') triggerAvatarUpload(); else clearAvatar(name);
      });
      setTimeout(() => {
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('keydown', keys, true);
        window.addEventListener('scroll', close, {capture: true, passive: true});
      });
      menu.querySelector('button').focus({preventScroll: true});
    };
    window.clearAvatar = async function(name) {
      if (await askConfirm(`清除 ${name} 的照片？`, '會改回預設頭像。要用回來得重新上傳。', '清除照片')) {
        delete playerAvatars[name];
        localCache.set('rebas_player_avatars', JSON.stringify(playerAvatars));
        renderAll();
        await commitAvatarsToGitHub(playerAvatars, `delete: remove avatar for ${name}`);
      }
    };


