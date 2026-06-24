// ==UserScript==
// @name         超星网课PDF任务点直链提取器
// @namespace    https://mooc1.chaoxing.com/
// @version      1.0
// @description  实时扫描超星网课PDF任务点，并在页面左下角偏中生成纯白方块状悬浮面板，支持一键预览下载与复制直链。
// @author       Shao G.
// @match        *://*.chaoxing.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=chaoxing.com
// @grant        none
// @run-at       document-end
// ==/UserScript==

(function() {
    'use strict';

    // 存储已经获取和请求过的 objectId，防止单环境下重复调用接口
    const processedObjectIds = new Set();
    // 存储最终在Top窗口汇总的PDF结果
    const discoveredPdfs = new Map();

    function clearDiscovered() {
        processedObjectIds.clear();
        discoveredPdfs.clear();
        if (window.top === window.self) {
            const toggleBtn = document.getElementById('cx-pdf-toggle-btn');
            const listContent = document.getElementById('cx-pdf-list-content');
            if (toggleBtn) {
                toggleBtn.innerText = `📄 PDF 提取面板 (0)`;
            }
            if (listContent) {
                listContent.innerHTML = `<div id="cx-pdf-empty-tip">暂未发现PDF任务点，请确保已切换到包含文档的任务点卡片</div>`;
            }
        }
    }

    function broadcastClear() {
        clearDiscovered();
        const iframes = document.querySelectorAll('iframe');
        iframes.forEach(iframe => {
            try {
                if (iframe.contentWindow) {
                    iframe.contentWindow.postMessage({ type: "CX_CLEAR_CACHE" }, "*");
                }
            } catch (e) {
                console.warn("[超星PDF提取] 广播清除缓存异常:", e);
            }
        });
    }

    // 监听子 Frame 清除缓存指令
    window.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'CX_CLEAR_CACHE') {
            clearDiscovered();
        }
    });

    // 自定义提示弹窗通知 (Toast)
    function showToast(message) {
        let toastContainer = document.getElementById('cx-pdf-toast-container');
        if (!toastContainer) {
            toastContainer = document.createElement('div');
            toastContainer.id = 'cx-pdf-toast-container';
            const style = document.createElement('style');
            style.innerHTML = `
                #cx-pdf-toast-container {
                    position: fixed;
                    top: 25px;
                    left: 50%;
                    transform: translateX(-50%);
                    z-index: 10000000;
                    display: flex;
                    flex-direction: column;
                    gap: 10px;
                    pointer-events: none;
                }
                .cx-pdf-toast {
                    pointer-events: auto;
                    background: #ffffff;
                    color: #1e293b;
                    border: 1px solid #cbd5e1;
                    border-left: 4px solid #f59e0b; /* 黄色警告条 */
                    padding: 12px 18px;
                    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15);
                    font-size: 13px;
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
                    line-height: 1.5;
                    max-width: 360px;
                    word-break: break-all;
                    display: flex;
                    align-items: flex-start;
                    gap: 12px;
                    opacity: 0;
                    transform: translateY(-20px);
                    transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
                }
                .cx-pdf-toast.show {
                    opacity: 1;
                    transform: translateY(0);
                }
                .cx-pdf-toast-close {
                    cursor: pointer;
                    color: #94a3b8;
                    font-weight: bold;
                    font-size: 16px;
                    border: none;
                    background: none;
                    padding: 0;
                    line-height: 1;
                }
                .cx-pdf-toast-close:hover {
                    color: #64748b;
                }
            `;
            document.head.appendChild(style);
            document.body.appendChild(toastContainer);
        }

        const toast = document.createElement('div');
        toast.className = 'cx-pdf-toast';
        toast.innerHTML = `
            <div style="flex: 1;">${message}</div>
            <button class="cx-pdf-toast-close">×</button>
        `;
        toastContainer.appendChild(toast);

        // 动画显示
        setTimeout(() => toast.classList.add('show'), 10);

        const closeToast = () => {
            toast.classList.remove('show');
            toast.style.transform = 'translateY(-20px)';
            toast.style.opacity = '0';
            toast.addEventListener('transitionend', () => toast.remove());
        };

        toast.querySelector('.cx-pdf-toast-close').onclick = closeToast;

        // 5秒后自动关闭
        setTimeout(closeToast, 5000);
    }

    // ================= 1. 解析与提取逻辑 (所有Frame通用) =================

    function fetchPdfDirectLink(objectId, filename = "加载中或未知文件名.pdf") {
        if (processedObjectIds.has(objectId)) return;
        processedObjectIds.add(objectId);

        const apiUrl = `https://mooc1.chaoxing.com/ananas/status/${objectId}?flag=normal&_dc=${Date.now()}`;

        fetch(apiUrl)
            .then(res => res.json())
            .then(data => {
                if (data.status === "success" && data.pdf) {
                    const pdfUrl = data.pdf;
                    const finalFilename = data.filename || filename;

                    // 利用通信机制，将数据推送到最顶层的 Top 窗口
                    window.top.postMessage({
                        type: "CX_PDF_FOUND",
                        objectId: objectId,
                        filename: finalFilename,
                        pdfUrl: pdfUrl
                    }, "*");
                }
            })
            .catch(err => console.error("[超星PDF提取] 接口异常:", err));
    }

    function scanPageResources() {
        if (window.attachments && window.attachments.length > 0) {
            window.attachments.forEach(att => {
                if (att.property && att.property.objectid) {
                    fetchPdfDirectLink(att.property.objectid, att.property.name);
                }
            });
        }

        const iframes = document.querySelectorAll('iframe');
        iframes.forEach(iframe => {
            try {
                let objId = iframe.getAttribute('objectid');
                if (!objId) {
                    const src = iframe.getAttribute('src') || '';
                    const match = src.match(/objectid=([a-f0-9]{32})/i);
                    if (match) objId = match[1];
                }

                if (objId) {
                    fetchPdfDirectLink(objId);
                } else {
                    const subWin = iframe.contentWindow;
                    if (subWin && subWin.attachments && subWin.attachments.length > 0) {
                        subWin.attachments.forEach(att => {
                            if (att.property && att.property.objectid) {
                                fetchPdfDirectLink(att.property.objectid, att.property.name);
                            }
                        });
                    }
                }
            } catch (e) {
                console.warn("[超星PDF提取] 扫描子 iframe 异常:", e);
            }
        });
    }

    // ================= 2. 界面视图逻辑 (仅在最顶层 Top 窗口渲染) =================

    if (window.top === window.self) {
        // 动态注入悬浮面板样式 (纯白方块风格，左下角100px定位)
        const style = document.createElement('style');
        style.innerHTML = `
            #cx-pdf-container {
                position: fixed;
                left: 100px;
                bottom: 25px;
                z-index: 9999999;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
                user-select: none;
                display: flex;
                flex-direction: column-reverse; /* 使主面板在按钮上方弹出 */
                align-items: flex-start;
            }
            #cx-pdf-toggle-btn {
                background: #ffffff;
                color: #1e293b;
                border: 1px solid #cbd5e1;
                padding: 10px 16px;
                border-radius: 0px; /* 纯直角方块 */
                cursor: pointer;
                font-weight: bold;
                font-size: 13px;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
                transition: all 0.2s ease;
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
            }
            #cx-pdf-toggle-btn:hover {
                background: #f8fafc;
                border-color: #94a3b8;
            }
            #cx-pdf-main-panel {
                display: none;
                background: #ffffff;
                width: 330px;
                max-height: 400px;
                border-radius: 0px; /* 纯直角方块 */
                margin-bottom: 10px; /* 底部间距，与按钮隔开 */
                border: 1px solid #cbd5e1;
                box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15);
                overflow: hidden;
                display: flex;
                flex-direction: column;
            }
            .cx-pdf-header {
                background: #f8fafc;
                border-bottom: 1px solid #e2e8f0;
                padding: 10px 14px;
                font-size: 12px;
                color: #64748b;
                text-align: center;
                line-height: 1.4;
            }
            #cx-pdf-list-content {
                overflow-y: auto;
                padding: 0 14px;
                max-height: 330px;
            }
            .cx-pdf-card-item {
                position: relative;
                border-bottom: 1px solid #f1f5f9;
                padding: 12px 0;
            }
            .cx-pdf-card-item:last-child {
                border-bottom: none;
            }
            .cx-pdf-file-name {
                font-size: 13px;
                font-weight: 600;
                color: #1e293b;
                margin-bottom: 8px;
                word-break: break-all;
                line-height: 1.4;
            }
            .cx-pdf-action-group {
                display: flex;
                gap: 8px;
            }
            .cx-pdf-btn-action {
                flex: 1;
                text-align: center;
                font-size: 12px;
                color: #ffffff;
                background: #2563eb; /* 经典蓝按钮 */
                padding: 6px 0;
                border-radius: 0px; /* 纯直角方块 */
                text-decoration: none;
                cursor: pointer;
                transition: background 0.2s;
                border: none;
                outline: none;
            }
            .cx-pdf-btn-action:hover {
                background: #1d4ed8;
            }
            .cx-pdf-btn-action.copy-type {
                background: #475569; /* 深灰按钮 */
            }
            .cx-pdf-btn-action.copy-type:hover {
                background: #334155;
            }
            #cx-pdf-empty-tip {
                padding: 30px 0;
                text-align: center;
                color: #94a3b8;
                font-size: 13px;
            }

        `;
        document.head.appendChild(style);

        // 创建 UI 组件结构
        const container = document.createElement('div');
        container.id = 'cx-pdf-container';
        container.innerHTML = `
            <div id="cx-pdf-toggle-btn">📄 PDF 提取面板 (0)</div>
            <div id="cx-pdf-main-panel" style="display: none;">
                <div class="cx-pdf-header">
                    💡 提示：已切换至新章节时列表会自动刷新。
                </div>
                <div id="cx-pdf-list-content">
                    <div id="cx-pdf-empty-tip">暂未发现PDF任务点，请确保已切换到包含文档的任务点卡片</div>
                </div>
            </div>
        `;
        document.body.appendChild(container);

        const toggleBtn = document.getElementById('cx-pdf-toggle-btn');
        const mainPanel = document.getElementById('cx-pdf-main-panel');
        const listContent = document.getElementById('cx-pdf-list-content');

        // 点击按钮展开/收起面板
        toggleBtn.onclick = (e) => {
            e.stopPropagation();
            mainPanel.style.display = mainPanel.style.display === 'none' ? 'flex' : 'none';
        };

        // 监听跨域/同域 iframe 往外层投递的 PDF 解析结果
        window.addEventListener('message', (event) => {
            if (event.data && event.data.type === 'CX_PDF_FOUND') {
                const { objectId, filename, pdfUrl } = event.data;

                if (!discoveredPdfs.has(pdfUrl)) {
                    discoveredPdfs.set(pdfUrl, { objectId, filename });

                    const currentEmptyTip = document.getElementById('cx-pdf-empty-tip');
                    if (currentEmptyTip) currentEmptyTip.remove();

                    // 更新全局数量状态
                    toggleBtn.innerText = `📄 PDF 提取面板 (${discoveredPdfs.size})`;

                    // 提取链接中的后缀
                    let linkExt = 'pdf';
                    try {
                        const urlObj = new URL(pdfUrl);
                        const pathname = urlObj.pathname;
                        const lastSegment = pathname.substring(pathname.lastIndexOf('/') + 1);
                        const extMatch = lastSegment.match(/\.([a-zA-Z0-9]+)(?:[\?#]|$)/);
                        if (extMatch) {
                            linkExt = extMatch[1].toLowerCase();
                        }
                    } catch (e) {
                        console.error("[超星PDF提取] 解析链接后缀失败:", e);
                    }

                    // 提取原始文件名的后缀
                    let originalExt = '';
                    const lastDotIndex = filename.lastIndexOf('.');
                    if (lastDotIndex !== -1 && lastDotIndex > 0) {
                        originalExt = filename.substring(lastDotIndex + 1).toLowerCase();
                    }

                    // 构造显示的文件名：原始名 + 链接后缀
                    let displayName = filename;
                    if (lastDotIndex !== -1 && lastDotIndex > 0) {
                        displayName = filename.substring(0, lastDotIndex) + '.' + linkExt;
                    } else {
                        displayName = filename + '.' + linkExt;
                    }

                    // 检查后缀是否不同，不同则生成黄色警告标识
                    let warningIconHtml = '';
                    if (originalExt && originalExt !== linkExt) {
                        warningIconHtml = ` <span class="cx-pdf-warning-icon" style="color: #eab308; cursor: pointer; font-weight: bold; margin-left: 6px;" title="点击查看原文件名提示">⚠️</span>`;
                    }

                    // 动态构建列表子卡片
                    const card = document.createElement('div');
                    card.className = 'cx-pdf-card-item';
                    card.innerHTML = `
                        <div class="cx-pdf-file-name">📌 ${displayName}${warningIconHtml}</div>
                        <div class="cx-pdf-action-group" style="margin-top: 8px;">
                            <a class="cx-pdf-btn-action" href="${pdfUrl}" target="_blank">打开链接</a>
                            <button class="cx-pdf-btn-action download-type" data-link="${pdfUrl}" data-name="${displayName}">下载PDF</button>
                            <button class="cx-pdf-btn-action copy-type" data-link="${pdfUrl}">复制链接</button>
                        </div>
                    `;

                    // 绑定警告图标点击事件
                    const warningIcon = card.querySelector('.cx-pdf-warning-icon');
                    if (warningIcon) {
                        warningIcon.onclick = function() {
                            showToast(`💡 提示：原文件名为「<strong>${filename}</strong>」，超星学习通已自动将其转码为 <strong>${linkExt.toUpperCase()}</strong> 格式预览。`);
                        };
                    }

                    // 绑定下载事件
                    card.querySelector('.download-type').onclick = function() {
                        const targetLink = this.getAttribute('data-link');
                        const name = this.getAttribute('data-name');
                        const originalText = this.innerText;
                        this.innerText = '下载中...';
                        this.disabled = true;

                        fetch(targetLink)
                            .then(res => {
                                if (!res.ok) throw new Error('网络响应错误');
                                return res.blob();
                            })
                            .then(blob => {
                                const blobUrl = window.URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = blobUrl;
                                a.download = name;
                                document.body.appendChild(a);
                                a.click();
                                a.remove();
                                window.URL.revokeObjectURL(blobUrl);

                                this.innerText = '已下载!';
                                this.style.background = '#10b981'; // 成功时短暂变绿
                                setTimeout(() => {
                                    this.innerText = originalText;
                                    this.style.background = '';
                                    this.disabled = false;
                                }, 1500);
                            })
                            .catch(err => {
                                console.error("[超星PDF提取] 下载失败:", err);
                                // 回退方案：直接新标签页打开触发/尝试下载
                                const a = document.createElement('a');
                                a.href = targetLink;
                                a.download = name;
                                a.target = '_blank';
                                document.body.appendChild(a);
                                a.click();
                                a.remove();

                                this.innerText = '尝试下载';
                                setTimeout(() => {
                                    this.innerText = originalText;
                                    this.disabled = false;
                                }, 1500);
                            });
                    };

                    // 绑定复制事件与反馈
                    card.querySelector('.copy-type').onclick = function() {
                        const targetLink = this.getAttribute('data-link');
                        navigator.clipboard.writeText(targetLink).then(() => {
                            const originalText = this.innerText;
                            this.innerText = '已复制!';
                            this.style.background = '#10b981'; // 成功时短暂变绿
                            setTimeout(() => {
                                this.innerText = originalText;
                                this.style.background = '#475569';
                            }, 1200);
                        }).catch(err => {
                            console.error("[超星PDF提取] 复制失败:", err);
                            alert("复制失败，请手动打开后复制地址栏。");
                        });
                    };

                    // 新发现的资源向上追加插入
                    listContent.insertBefore(card, listContent.firstChild);
                }
            }
        });

        // 监听 URL 变化，切换章节时重置
        let lastUrl = window.location.href;
        setInterval(() => {
            if (window.location.href !== lastUrl) {
                lastUrl = window.location.href;
                broadcastClear();
            }
        }, 500);

        window.oopen = (url) => window.open(url, '_blank');
    }

    // ================= 3. 定时轮询驱动引擎 =================
    setInterval(scanPageResources, 2500);
    scanPageResources();
})();