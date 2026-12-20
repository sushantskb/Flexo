export const uploadToCloudinary = async (file: File, scope: string) => {
 const auth=await fetch('/api/admin/image-upload',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope})});
 const settings=await auth.json();if(!auth.ok)throw Error(settings.message || 'Image authorization failed.');
 const body=new FormData();body.append('file',file);body.append('public_id',settings.publicId);body.append('timestamp',String(settings.timestamp));body.append('signature',settings.signature);body.append('api_key',settings.apiKey);
 const response=await fetch(`https://api.cloudinary.com/v1_1/${settings.cloud}/image/upload`,{method:'POST',body});
 if(!response.ok)throw Error('Image upload failed.');return (await response.json()).secure_url as string;
};
