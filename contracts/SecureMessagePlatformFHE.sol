// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract SecureMessagePlatformFHE is SepoliaConfig {
    struct EncryptedMessage {
        uint256 id;
        euint32 encryptedSender;
        euint32 encryptedRecipient;
        euint32 encryptedContent;
        uint256 timestamp;
    }
    
    struct DecryptedMessage {
        string sender;
        string recipient;
        string content;
        bool isRevealed;
    }

    uint256 public messageCount;
    mapping(uint256 => EncryptedMessage) public encryptedMessages;
    mapping(uint256 => DecryptedMessage) public decryptedMessages;

    mapping(string => euint32) private encryptedRecipientCount;
    string[] private recipientList;

    mapping(uint256 => uint256) private requestToMessageId;

    event MessageSent(uint256 indexed id, uint256 timestamp);
    event DecryptionRequested(uint256 indexed id);
    event MessageDecrypted(uint256 indexed id);

    modifier onlySender(uint256 messageId) {
        _; // Access control can be added here
    }

    /// @notice Submit a new encrypted message
    function submitEncryptedMessage(
        euint32 encryptedSender,
        euint32 encryptedRecipient,
        euint32 encryptedContent
    ) public {
        messageCount += 1;
        uint256 newId = messageCount;

        encryptedMessages[newId] = EncryptedMessage({
            id: newId,
            encryptedSender: encryptedSender,
            encryptedRecipient: encryptedRecipient,
            encryptedContent: encryptedContent,
            timestamp: block.timestamp
        });

        decryptedMessages[newId] = DecryptedMessage({
            sender: "",
            recipient: "",
            content: "",
            isRevealed: false
        });

        emit MessageSent(newId, block.timestamp);
    }

    /// @notice Request decryption of a message
    function requestMessageDecryption(uint256 messageId) public onlySender(messageId) {
        EncryptedMessage storage msgData = encryptedMessages[messageId];
        require(!decryptedMessages[messageId].isRevealed, "Already decrypted");

        bytes32 ;
        ciphertexts[0] = FHE.toBytes32(msgData.encryptedSender);
        ciphertexts[1] = FHE.toBytes32(msgData.encryptedRecipient);
        ciphertexts[2] = FHE.toBytes32(msgData.encryptedContent);

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptMessage.selector);
        requestToMessageId[reqId] = messageId;

        emit DecryptionRequested(messageId);
    }

    /// @notice Callback for decrypted message data
    function decryptMessage(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 messageId = requestToMessageId[requestId];
        require(messageId != 0, "Invalid request");

        EncryptedMessage storage eMsg = encryptedMessages[messageId];
        DecryptedMessage storage dMsg = decryptedMessages[messageId];
        require(!dMsg.isRevealed, "Already decrypted");

        FHE.checkSignatures(requestId, cleartexts, proof);

        string[] memory results = abi.decode(cleartexts, (string[]));

        dMsg.sender = results[0];
        dMsg.recipient = results[1];
        dMsg.content = results[2];
        dMsg.isRevealed = true;

        if (FHE.isInitialized(encryptedRecipientCount[dMsg.recipient]) == false) {
            encryptedRecipientCount[dMsg.recipient] = FHE.asEuint32(0);
            recipientList.push(dMsg.recipient);
        }
        encryptedRecipientCount[dMsg.recipient] = FHE.add(
            encryptedRecipientCount[dMsg.recipient],
            FHE.asEuint32(1)
        );

        emit MessageDecrypted(messageId);
    }

    /// @notice Get decrypted message details
    function getDecryptedMessage(uint256 messageId) public view returns (
        string memory sender,
        string memory recipient,
        string memory content,
        bool isRevealed
    ) {
        DecryptedMessage storage r = decryptedMessages[messageId];
        return (r.sender, r.recipient, r.content, r.isRevealed);
    }

    /// @notice Get encrypted recipient count
    function getEncryptedRecipientCount(string memory recipient) public view returns (euint32) {
        return encryptedRecipientCount[recipient];
    }

    /// @notice Request decryption of recipient count
    function requestRecipientCountDecryption(string memory recipient) public {
        euint32 count = encryptedRecipientCount[recipient];
        require(FHE.isInitialized(count), "Recipient not found");

        bytes32 ;
        ciphertexts[0] = FHE.toBytes32(count);

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptRecipientCount.selector);
        requestToMessageId[reqId] = bytes32ToUint(keccak256(abi.encodePacked(recipient)));
    }

    /// @notice Callback for decrypted recipient count
    function decryptRecipientCount(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 recipientHash = requestToMessageId[requestId];
        string memory recipient = getRecipientFromHash(recipientHash);

        FHE.checkSignatures(requestId, cleartexts, proof);

        uint32 count = abi.decode(cleartexts, (uint32));
        // Handle decrypted count as needed
    }

    function bytes32ToUint(bytes32 b) private pure returns (uint256) {
        return uint256(b);
    }

    function getRecipientFromHash(uint256 hash) private view returns (string memory) {
        for (uint i = 0; i < recipientList.length; i++) {
            if (bytes32ToUint(keccak256(abi.encodePacked(recipientList[i]))) == hash) {
                return recipientList[i];
            }
        }
        revert("Recipient not found");
    }
}
