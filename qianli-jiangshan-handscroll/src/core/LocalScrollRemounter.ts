// 第三轮：全屏拖拽本地超清长卷热重裱与文件点选器

export class LocalScrollRemounter {
  private readonly dropVeil: HTMLDivElement;
  private readonly fileInput: HTMLInputElement;
  private readonly onFileSelected: (file: File) => Promise<void>;
  private dragDepth = 0;

  constructor(container: HTMLElement, onFileSelected: (file: File) => Promise<void>) {
    this.onFileSelected = onFileSelected;

    this.dropVeil = document.createElement('div');
    this.dropVeil.className = 'remount-drop-veil';
    this.dropVeil.setAttribute('aria-hidden', 'true');
    const txt = document.createElement('span');
    txt.className = 'remount-drop-text';
    txt.textContent = '松手裱卷';
    this.dropVeil.appendChild(txt);
    container.appendChild(this.dropVeil);

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = 'image/jpeg,image/png,image/webp,image/avif';
    this.fileInput.style.display = 'none';
    this.fileInput.setAttribute('aria-label', '选择本地长卷');
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (file) {
        void this.onFileSelected(file);
        this.fileInput.value = '';
      }
    });
    container.appendChild(this.fileInput);

    window.addEventListener('dragenter', this.handleDragEnter);
    window.addEventListener('dragover', this.handleDragOver);
    window.addEventListener('dragleave', this.handleDragLeave);
    window.addEventListener('drop', this.handleDrop);
  }

  public openPicker(): void {
    this.fileInput.click();
  }

  private readonly handleDragEnter = (e: DragEvent): void => {
    e.preventDefault();
    this.dragDepth++;
    this.dropVeil.classList.add('is-active');
  };

  private readonly handleDragOver = (e: DragEvent): void => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  private readonly handleDragLeave = (e: DragEvent): void => {
    e.preventDefault();
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) {
      this.dropVeil.classList.remove('is-active');
    }
  };

  private readonly handleDrop = (e: DragEvent): void => {
    e.preventDefault();
    this.dragDepth = 0;
    this.dropVeil.classList.remove('is-active');
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void this.onFileSelected(file);
    }
  };

  public dispose(): void {
    window.removeEventListener('dragenter', this.handleDragEnter);
    window.removeEventListener('dragover', this.handleDragOver);
    window.removeEventListener('dragleave', this.handleDragLeave);
    window.removeEventListener('drop', this.handleDrop);
    this.dropVeil.remove();
    this.fileInput.remove();
  }
}
