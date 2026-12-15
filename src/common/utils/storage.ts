import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { RequestHandler } from "express";
import { AppError } from "../middleware/errorHandler.js";
import { publicAssetRequest, publicFilename, publicFolder } from "./public-file-policy.js";

function uploadRoot() {
  const value = process.env.UPLOAD_PATH || "uploads";
  return path.resolve(process.platform==="win32" && value.startsWith("/") ? "uploads" : value);
}

function beneath(root:string, candidate:string) {
  const relative = path.relative(root,candidate);
  return relative !== "" && relative !== ".." && !relative.startsWith(".."+path.sep) && !path.isAbsolute(relative);
}

export function uploadStagingDirectory() {
  const root = uploadRoot();
  const staging = path.resolve(process.env.UPLOAD_STAGING_PATH || root+"-staging");
  if (root===staging || beneath(root,staging) || beneath(staging,root)) {
    throw new AppError("Upload storage is unavailable.",503);
  }
  return staging;
}

async function publicDirectory(folder: string, create = false) {
  if (!publicFolder(folder)) throw new AppError("Unknown public asset collection.",400);
  const root = uploadRoot();
  if (create) await fs.mkdir(root,{recursive:true});
  const canonicalRoot = await fs.realpath(root);
  let directory = canonicalRoot;
  for (const segment of folder.split("/")) {
    directory = path.join(directory,segment);
    if (create) await fs.mkdir(directory).catch(error=>{if(error.code!=="EEXIST") throw error;});
    const info = await fs.lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new AppError("Asset collection unavailable.",404);
  }
  if (!beneath(canonicalRoot,await fs.realpath(directory))) throw new AppError("Asset collection unavailable.",404);
  return directory;
}

async function existingAsset(folder:string, filename:string) {
  if (!publicFilename(filename)) throw new AppError("Invalid asset name.",400);
  const directory = await publicDirectory(folder);
  const asset = path.join(directory,filename);
  const info = await fs.lstat(asset);
  if (!info.isFile() || info.isSymbolicLink()) throw new AppError("Asset unavailable.",404);
  return {asset,info};
}

function publicUrl(folder:string,filename:string) {
  const base = (process.env.IMAGE_BASE_URL || "http://localhost:4005/uploads").replace(/\/$/,"");
  return base + "/" + folder + "/" + encodeURIComponent(filename);
}

export const publicUploads: RequestHandler = async (req,res,next) => {
  if (req.method!=="GET" && req.method!=="HEAD") { next(); return; }
  const match = publicAssetRequest(req.path);
  if (!match) { res.sendStatus(404); return; }
  try {
    const {asset} = await existingAsset(match.folder,match.filename);
    res.set("Cross-Origin-Resource-Policy","cross-origin");
    if (/\.pdf$/i.test(match.filename)) res.attachment(match.filename);
    res.sendFile(asset,{dotfiles:"deny",maxAge:300000},error=>{ if(error) next(error); });
  } catch (error) {
    if (error instanceof AppError || (error as NodeJS.ErrnoException).code==="ENOENT") {
      res.sendStatus(404);
      return;
    }
    next(error);
  }
};

export class StorageService {
  static async uploadFile(localPath:string, folder = "assets") {
    const source = path.resolve(localPath);
    if (!beneath(uploadStagingDirectory(),source)) throw new AppError("Upload storage unavailable.",503);
    try {
      const directory = await publicDirectory(folder,true);
      const filename = randomUUID()+".webp";
      let bytes:Buffer;
      try {
        const input = sharp(source,{limitInputPixels:16000000,failOn:"warning"});
        const metadata = await input.metadata();
        if (!metadata.format || !["jpeg","png","webp"].includes(metadata.format)) {
          throw new Error("Unexpected image format");
        }
        bytes = await input.rotate().resize({width:1600,height:1600,fit:"inside",withoutEnlargement:true}).webp({quality:85}).toBuffer();
      } catch { throw new AppError("The uploaded file is not a supported image.",415); }
      await fs.writeFile(path.join(directory,filename),bytes,{flag:"wx",mode:0o644});
      return {filename,url:publicUrl(folder,filename)};
    } finally { await fs.unlink(source).catch(()=>{}); }
  }

  static async listAssets(folder = "assets") {
    if (!publicFolder(folder)) throw new AppError("Unknown public asset collection.",400);
    try {
      const directory = await publicDirectory(folder);
      const entries = await fs.readdir(directory,{withFileTypes:true});
      const list = await Promise.all(entries.filter(entry=>entry.isFile() && publicFilename(entry.name)).map(async entry=>{
        const {info} = await existingAsset(folder,entry.name);
        return {filename:entry.name,url:publicUrl(folder,entry.name),size:info.size,createdAt:info.birthtime};
      }));
      return list.sort((left,right)=>right.createdAt.getTime()-left.createdAt.getTime());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code==="ENOENT") return [];
      throw error;
    }
  }

  static async deleteAsset(filename:string,folder = "assets") {
    const {asset} = await existingAsset(folder,filename);
    await fs.unlink(asset);
  }

  static async renameAsset(filename:string,newFilename:string,folder = "assets") {
    const {asset,info} = await existingAsset(folder,filename);
    const ext = path.extname(filename);
    const base = newFilename.replace(/[^a-zA-Z0-9_-]/g,"-").replace(/^-+|-+$/g,"");
    const targetName = base + ext;
    if (!publicFilename(targetName)) throw new AppError("Choose a valid asset name.",400);
    if (targetName !== filename) {
      const target = path.join(path.dirname(asset),targetName);
      try { await fs.link(asset,target); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code==="EEXIST") throw new AppError("An asset with that name exists.",409);
        throw error;
      }
      await fs.unlink(asset);
    }
    return {filename:targetName,url:publicUrl(folder,targetName),size:info.size,createdAt:info.birthtime};
  }
}
