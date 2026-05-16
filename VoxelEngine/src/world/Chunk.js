export class Chunk {
    constructor(size = 64) {
        this.size = size;
        this.data = new Uint8Array(size * 64 * size);
    }

    getIndex(x, y, z) {
        return (x * 64 * this.size) + (y * this.size) + z;
    }

    getBlock(x, y, z) {
        if (x < 0 || x >= this.size || y < 0 || y >= 64 || z < 0 || z >= this.size) return 0;
        return this.data[this.getIndex(x, y, z)];
    }

    setBlock(x, y, z, type) {
        if (x < 0 || x >= this.size || y < 0 || y >= 64 || z < 0 || z >= this.size) return;
        this.data[this.getIndex(x, y, z)] = type;
    }

    // Exports chunk array into a standard base64 string for lightweight browser storage saving
    exportToString() {
        let binary = '';
        const len = this.data.byteLength;
        for (let i = 0; i < len; i++) {
            binary += String.fromCharCode(this.data[i]);
        }
        return btoa(binary);
    }

    // Decodes base64 back into raw chunk data layout when loading a world
    importFromString(str) {
        const binary = atob(str);
        for (let i = 0; i < binary.length; i++) {
            this.data[i] = binary.charCodeAt(i);
        }
    }
}