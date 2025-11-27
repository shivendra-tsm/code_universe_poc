import { Injectable } from '@nestjs/common';
import AdmZip from 'adm-zip';

@Injectable()
export class ZipService {
  async zipFolder(srcFolder: string, outPath: string) {
    const zip = new AdmZip();
    zip.addLocalFolder(srcFolder);
    zip.writeZip(outPath);
    return outPath;
  }
}
