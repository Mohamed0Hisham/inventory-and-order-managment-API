import express from "express";
import { pool } from "../../db.js";

const router = express.Router();

router.post("/register",async (req,res,next) => {
    /**
     * check required input
     * sanitize input
     * new user check 
     * hash password
     * save user
     * return response
     */
    
    const userDetails = req.body;
    if(!userDetails) throw new Error("missing user details");
    try {
        
    } catch (error) {
        
    }
    pool.query(registerUser)

    return res.status(201).json({})
} )


export default router;