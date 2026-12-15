import multer from "multer";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs";
import { uploadStagingDirectory } from "../utils/storage.js";
import { rasterExtension } from "../utils/public-file-policy.js";
import { AppError } from "./errorHandler.js";

export const upload = multer({
  storage:multer.diskStorage({
    destination:(_req,_file,callback)=>{
      const directory = uploadStagingDirectory();
      mkdir(directory,{recursive:true,mode:0o700},err=>callback(err,directory));
    },
    filename:(_req,file,callback)=>{
      callback(null,randomUUID() + rasterExtension(file.mimetype));
    },
  }),
  fileFilter:(_req,file,callback)=>{
    if (!rasterExtension(file.mimetype)) return callback(new AppError("Choose a JPEG, PNG or WebP image.",415));
    callback(null,true);
  },
  limits:{fileSize:8*1024*1024,files:1,fields:20,fieldSize:32*1024,parts:21},
});
